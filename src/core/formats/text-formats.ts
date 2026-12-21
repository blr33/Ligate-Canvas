/**
 * Readers for the text formats that are not GenBank or FASTA: EMBL, GFF3
 * (with its sequences in a ##FASTA section) and bare sequence text.
 *
 * The GFF3 reader follows pStash's (MIT licence); see NOTICE.md.
 */
import type { DnaSequence, Feature, Strand } from '../types';
import { emptySequence, newId, normalizeSeq } from '../sequence';
import { parseFasta } from '../fasta';
import { parseFeatureTable } from '../genbank';
import { importedStep } from './snapgene';
import { featureFrom } from './util';

/**
 * EMBL keeps the same feature table as GenBank, with every line of it
 * prefixed "FT" instead of two spaces, so the GenBank reader does the work.
 */
export function parseEmbl(text: string): DnaSequence[] {
  const records: DnaSequence[] = [];
  for (const chunk of text.split(/^\/\/\s*$/m)) {
    if (!/^ID {3}/m.test(chunk)) continue;
    let name = 'Untitled';
    let circular = false;
    const description: string[] = [];
    const featureLines: string[] = [];
    const seqChunks: string[] = [];
    let inSequence = false;
    for (const line of chunk.split(/\r?\n/)) {
      if (line.startsWith('ID   ')) {
        name = line.slice(5).split(';')[0]?.trim() || name;
        circular = /;\s*circular\s*;/i.test(line);
      } else if (line.startsWith('DE   ')) {
        description.push(line.slice(5).trim());
      } else if (line.startsWith('FT')) {
        featureLines.push('  ' + line.slice(2));
      } else if (line.startsWith('SQ')) {
        inSequence = true;
      } else if (inSequence && /^\s/.test(line)) {
        seqChunks.push(line.replace(/[\d\s]/g, ''));
      }
    }
    const seq = normalizeSeq(seqChunks.join(''));
    records.push({
      ...emptySequence(name),
      id: newId('seq'),
      seq,
      topology: circular ? 'circular' : 'linear',
      features: parseFeatureTable(featureLines, seq.length),
      history: [importedStep('EMBL')],
      ...(description.length > 0 ? { description: description.join(' ') } : {}),
    });
  }
  return records;
}

export function looksLikeEmbl(text: string): boolean {
  return /^ID {3}\S/.test(text.trimStart());
}

export function looksLikeGff3(text: string): boolean {
  return /^##gff-version\s+3/.test(text.trimStart());
}

/**
 * GFF3 lists features as tab-separated rows (sequence, source, type, start,
 * end, score, strand, phase, attributes) and, optionally, the sequences
 * themselves after a ##FASTA line. Features whose sequence is not in the
 * file are left out, because there is nothing to draw them on.
 */
export function parseGff3(text: string): { records: DnaSequence[]; skipped: number } {
  const fastaAt = text.search(/^##FASTA\s*$/m);
  const table = fastaAt >= 0 ? text.slice(0, fastaAt) : text;
  const sequences = fastaAt >= 0 ? parseFasta(text.slice(fastaAt).replace(/^##FASTA\s*$/m, '')) : [];

  const rows = new Map<string, string[][]>();
  const circularIds = new Set<string>();
  for (const line of table.split(/\r?\n/)) {
    if (line.startsWith('#') || line.trim() === '') continue;
    const cols = line.split('\t');
    if (cols.length < 9) continue;
    const id = decode(cols[0] as string);
    if (/(?:^|;)Is_circular=true(?:;|$)/i.test(cols[8] as string)) circularIds.add(id);
    const list = rows.get(id) ?? [];
    list.push(cols);
    rows.set(id, list);
  }

  let skipped = 0;
  for (const [id, list] of rows) if (!sequences.some((s) => s.name === id)) skipped += list.length;

  const records = sequences.map((s) => {
    const circular = circularIds.has(s.name);
    const features: Feature[] = [];
    for (const cols of rows.get(s.name) ?? []) {
      const type = cols[2] as string;
      if (type === 'region' || type === 'source') continue;
      const attrs = attributes(cols[8] as string);
      const strand: Strand = cols[6] === '-' ? -1 : 1;
      const name = attrs['Name'] ?? attrs['gene'] ?? attrs['label'] ?? attrs['ID'] ?? type;
      let first = Number(cols[3]);
      let last = Number(cols[4]);
      // GFF writes an origin-spanning feature with an end past the length.
      if (circular && last > s.seq.length) last -= s.seq.length;
      if (!circular && first > last) [first, last] = [last, first];
      const feature = featureFrom(name, type, first, last, strand, s.seq.length, circular, {
        color: attrs['color'] ?? attrs['Color'],
        notes: attrs,
      });
      if (feature) features.push(feature);
      else skipped++;
    }
    return {
      ...s,
      topology: circular ? ('circular' as const) : ('linear' as const),
      features,
      history: [importedStep('GFF3')],
    };
  });
  return { records, skipped };
}

function decode(value: string): string {
  try { return decodeURIComponent(value); } catch { return value; }
}

function attributes(column: string): Record<string, string> {
  const out: Record<string, string> = Object.create(null);
  for (const part of column.split(';')) {
    const eq = part.indexOf('=');
    if (eq <= 0) continue;
    const key = decode(part.slice(0, eq).trim());
    if (key === '__proto__') continue;
    out[key] = decode(part.slice(eq + 1).trim());
  }
  return out;
}

/**
 * Bare bases with nothing else, as in a .txt or .seq file someone pasted a
 * sequence into. Numbers and spacing are ignored; anything else that is not
 * a base letter means this is not a sequence file, and nothing is made.
 */
export function parseRawSequence(text: string, name: string): DnaSequence | null {
  const body = text.replace(/[\d\s]/g, '');
  if (body.length === 0) return null;
  if (/[^ACGTURYSWKMBDHVNacgturyswkmbdhvn-]/.test(body)) return null;
  return {
    ...emptySequence(name),
    id: newId('seq'),
    seq: normalizeSeq(body.replace(/[Uu]/g, 'T')),
    topology: 'linear',
    history: [importedStep('plain text')],
  };
}
