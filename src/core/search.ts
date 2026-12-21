/**
 * One search over everything open: names, bases, residues and notebook text.
 * A pasted stretch of bases finds every sequence that carries it, on either
 * strand, and says where, without opening anything first.
 */
import { IUPAC, normalizeSeq, reverseComplement } from './sequence';
import { normalizeProtein } from './protein';
import { isDna, isNotebook, isProtein, type Item, type Strand } from './types';

export type HitKind = 'name' | 'sequence' | 'feature' | 'primer' | 'text';

export interface SearchHit {
  itemId: string;
  itemName: string;
  kind: HitKind;
  /** Where in the sequence, 0-based, when the hit is in one. */
  start?: number;
  end?: number;
  strand?: Strand;
  /** What to show in the result list. */
  detail: string;
}

export interface SearchResult {
  hits: SearchHit[];
  /** True when the query was read as bases rather than as words. */
  asSequence: boolean;
  /** Bases the query was read as, if it was. */
  query: string;
}

/** Eight or more letters that are all base codes: that is a sequence, not a word. */
function readsAsBases(raw: string): boolean {
  const cleaned = raw.replace(/\s/g, '');
  return cleaned.length >= 8 && /^[ACGTUacgtuRYSWKMBDHVNryswkmbdhvn]+$/.test(cleaned);
}

/** Positions where `needle` occurs in `haystack`, allowing IUPAC codes in the needle. */
export function findMatches(haystack: string, needle: string, circular = false): number[] {
  if (needle === '' || haystack === '') return [];
  const text = circular ? haystack + haystack.slice(0, needle.length - 1) : haystack;
  const out: number[] = [];
  const plain = /^[ACGT]+$/.test(needle);

  if (plain) {
    let at = text.indexOf(needle);
    while (at !== -1 && at < haystack.length) {
      out.push(at);
      at = text.indexOf(needle, at + 1);
    }
    return out;
  }

  for (let at = 0; at + needle.length <= text.length && at < haystack.length; at++) {
    let ok = true;
    for (let i = 0; i < needle.length; i++) {
      const allowed = IUPAC[needle[i] as string] ?? '';
      if (!allowed.includes(text[at + i] as string)) { ok = false; break; }
    }
    if (ok) out.push(at);
  }
  return out;
}

const MAX_HITS_PER_ITEM = 20;

/** Search everything open. An empty query finds nothing. */
export type SearchMode='All'|'Files'|'Features'|'Bases';
export function search(items: Item[], raw: string,mode:SearchMode='All'): SearchResult {
  const trimmed = raw.trim();
  if (trimmed === '') return { hits: [], asSequence: false, query: '' };

  if(mode==='Bases'){
    const query=trimmed.toUpperCase().replace(/\s/g,'').replaceAll('U','T');
    if(!/^[ACGTRYSWKMBDHVN]+$/.test(query))return {hits:[],asSequence:true,query};
    return {hits:sequenceHits(items.filter(isDna),query).filter(h=>h.kind==='sequence'),asSequence:true,query};
  }
  if (mode==='All' && readsAsBases(trimmed)) {
    const query = normalizeSeq(trimmed).replace(/U/g, 'T');
    return { hits: sequenceHits(items, query), asSequence: true, query };
  }

  const needle = trimmed.toLowerCase();
  const hits: SearchHit[] = [];

  for (const item of items) {
    if (mode!=='Features' && item.name.toLowerCase().includes(needle)) {
      hits.push({ itemId: item.id, itemName: item.name, kind: 'name', detail: kindOf(item) });
    }
    if(mode==='Files')continue;
    if (isDna(item)) {
      for (const feature of item.features) {
        if (feature.name.toLowerCase().includes(needle) || feature.type.toLowerCase().includes(needle)) {
          hits.push({
            itemId: item.id, itemName: item.name, kind: 'feature',
            start: feature.start, end: feature.end, strand: feature.strand,
            detail: `${feature.name}, ${feature.type}, bases ${feature.start + 1}\u2013${feature.end}`,
          });
        }
      }
      for (const primer of item.primers) {
        if (primer.name.toLowerCase().includes(needle)) {
          hits.push({ itemId: item.id, itemName: item.name, kind: 'primer', detail: `primer ${primer.name}` });
        }
      }
    }
    if(mode==='Features')continue;
    if (isProtein(item) && /^[A-Za-z*]{4,}$/.test(trimmed)) {
      // A run of letters that are all residue codes is looked for in the chain
      // as well as in the name, since that is how a protein is searched for.
      const residues = normalizeProtein(trimmed);
      let at = item.seq.indexOf(residues);
      while (at !== -1 && hits.length < MAX_HITS_PER_ITEM) {
        hits.push({
          itemId: item.id, itemName: item.name, kind: 'sequence',
          start: at, end: at + residues.length,
          detail: `residues ${at + 1}\u2013${at + residues.length}`,
        });
        at = item.seq.indexOf(residues, at + 1);
      }
    }
    if (isNotebook(item)) {
      for (const block of item.blocks) {
        const text = block.kind === 'text'
          ? block.text
          : block.kind === "date" ? block.date : block.kind === "image" ? block.caption
          : [block.caption, ...block.header, ...block.rows.flat()].join(' ');
        const at = text.toLowerCase().indexOf(needle);
        if (at !== -1) {
          hits.push({
            itemId: item.id, itemName: item.name, kind: 'text',
            detail: excerpt(text, at, trimmed.length),
          });
          break;
        }
      }
    }
  }
  return { hits, asSequence: false, query: trimmed };
}

function kindOf(item: Item): string {
  if (isProtein(item)) return 'protein';
  if (isNotebook(item)) return 'notebook entry';
  return isDna(item) && item.topology === 'circular' ? 'plasmid' : 'linear DNA';
}

function sequenceHits(items: Item[], query: string): SearchHit[] {
  const hits: SearchHit[] = [];
  const reverse = reverseComplement(query);
  const protein = normalizeProtein(query);

  for (const item of items) {
    if (isDna(item)) {
      const circular = item.topology === 'circular';
      const sequence=item.molecule==='rna'?item.seq.replaceAll('U','T'):item.seq;
      for (const at of findMatches(sequence, query, circular).slice(0, MAX_HITS_PER_ITEM)) {
        hits.push({
          itemId: item.id, itemName: item.name, kind: 'sequence',
          start: at, end: at + query.length, strand: 1,
          detail: `forward strand, bases ${at + 1}\u2013${at + query.length}`,
        });
      }
      if (reverse !== query) {
        for (const at of findMatches(sequence, reverse, circular).slice(0, MAX_HITS_PER_ITEM)) {
          hits.push({
            itemId: item.id, itemName: item.name, kind: 'sequence',
            start: at, end: at + query.length, strand: -1,
            detail: `reverse strand, bases ${at + 1}\u2013${at + query.length}`,
          });
        }
      }
      for (const primer of item.primers) {
        if (primer.sequence.toUpperCase().includes(query)) {
          hits.push({ itemId: item.id, itemName: item.name, kind: 'primer', detail: `inside primer ${primer.name}` });
        }
      }
    } else if (isProtein(item) && protein !== '') {
      let at = item.seq.indexOf(protein);
      while (at !== -1 && hits.length < MAX_HITS_PER_ITEM) {
        hits.push({
          itemId: item.id, itemName: item.name, kind: 'sequence',
          start: at, end: at + protein.length,
          detail: `residues ${at + 1}\u2013${at + protein.length}`,
        });
        at = item.seq.indexOf(protein, at + 1);
      }
    }
  }
  return hits;
}

function excerpt(text: string, at: number, length: number): string {
  const from = Math.max(0, at - 24);
  const to = Math.min(text.length, at + length + 24);
  return `${from > 0 ? '…' : ''}${text.slice(from, to).replace(/\s+/g, ' ')}${to < text.length ? '…' : ''}`;
}
