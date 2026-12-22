/**
 * Editing the bases of a sequence. Every edit moves the annotations with the
 * bases: a feature after the edit shifts, a feature that spans it grows or
 * shrinks, and a feature entirely inside a deletion goes away with it.
 */
import { newId, normalizeSeq, reverseComplement, subsequence, translate, setOrigin } from './sequence';
import type { DnaSequence, Feature, HistoryStep } from './types';

function step(kind: string, description: string): HistoryStep {
  return { id: newId('step'), kind, description, at: new Date().toISOString() };
}

/** Move one coordinate across an edit that replaced [start, end) with `length` bases. */
function moveEdge(at: number, start: number, end: number, length: number): number {
  if (at <= start) return at;
  if (at >= end) return at + length - (end - start);
  // Inside the stretch that was replaced: pin it to the near edge.
  return start + Math.min(length, at - start);
}

/** Replace the bases in [start, end) with `insert`, moving the features. */
export function replaceRange(doc: DnaSequence, start: number, end: number, insert: string): DnaSequence {
  // For an edit spanning the origin, rotate to the first untouched
  // position. The replaced arc is now one suffix, with one undo event.
  if(doc.topology==='circular' && end>doc.seq.length){
    const n=doc.seq.length;
    if(!n || start<0 || start>=n || end-start>n)return doc;
    const offset=end-n;
    const rotated=setOrigin(doc,offset);
    const result=replaceRange(rotated,start-offset,n,insert);
    return {...result,features:result.features.map(f=>({...f,wraps:f.end>result.seq.length}))};
  }
  const bases = doc.molecule==='rna' ? normalizeSeq(insert).replaceAll('T','U') : normalizeSeq(insert);
  const from = Math.max(0, Math.min(start, doc.seq.length));
  const to = Math.max(from, Math.min(end, doc.seq.length));
  const seq = doc.seq.slice(0, from) + bases + doc.seq.slice(to);

  const features: Feature[] = [];
  for (const f of doc.features) {
    if(doc.topology==='circular' && f.end>doc.seq.length && to===doc.seq.length && to>from){
      const head=f.end-doc.seq.length;
      const tail=f.start<from;
      if(head>=from && tail) features.push({...f,start:0,end:seq.length,wraps:false});
      else if(tail)features.push({...f,end:seq.length+head,wraps:true});
      else if(head>0 && from>0)features.push({...f,start:0,end:Math.min(head,from),wraps:false});
      continue;
    }
    // A feature wholly inside what was removed goes with it.
    if (f.start >= from && f.end <= to && to > from) continue;
    const moved = {
      ...f,
      start: moveEdge(f.start, from, to, bases.length),
      end: moveEdge(f.end, from, to, bases.length),
    };
    if (moved.end > moved.start) features.push(moved);
  }

  const removed = to - from;
  const what = removed === 0
    ? `Inserted ${bases.length} bases at ${from + 1}.`
    : bases.length === 0
      ? `Deleted bases ${from + 1}\u2013${to}.`
      : `Replaced bases ${from + 1}\u2013${to} with ${bases.length} bases.`;

  const primers=doc.primers.map(p=>{
    if(!p.site)return p;
    const {edge,strand}=p.site;
    const next=edge===from && from===to && strand===-1 ? edge+bases.length : moveEdge(edge,from,to,bases.length);
    return {...p,site:{edge:next,strand}};
  });
  return { ...doc, seq, features, primers, history: [...doc.history, step('edited', what)] };
}

export function insertBases(doc: DnaSequence, at: number, insert: string): DnaSequence {
  return replaceRange(doc, at, at, insert);
}

export function deleteRange(doc: DnaSequence, start: number, end: number): DnaSequence {
  return replaceRange(doc, start, end, '');
}

/** A copy under a new name, with its own ids, recorded as a copy. */
export function duplicate(doc: DnaSequence, name: string): DnaSequence {
  return {
    ...doc,
    id: newId('seq'),
    name,
    features: doc.features.map((f) => ({ ...f, id: newId('feat') })),
    primers: doc.primers.map((p) => ({ ...p, id: newId('primer') })),
    history: [
      ...doc.history,
      { ...step('copied', `Copied from ${doc.name}.`), parents: [doc.id] },
    ],
  };
}

/** The ways a stretch of sequence can be put on the clipboard, or pasted. */
export type SequenceForm = 'bases' | 'reverseComplement' | 'complement' | 'rna' | 'cdna' | 'protein';

export const SEQUENCE_FORM_LABELS: Record<SequenceForm, string> = {
  bases: 'Bases',
  reverseComplement: 'Reverse complement',
  complement: 'Complement',
  rna: 'RNA',
  cdna: 'cDNA, from RNA',
  protein: 'Protein',
};

/**
 * Convert a stretch of sequence into one of the forms above. `rna` transcribes
 * DNA, `cdna` reverse transcribes RNA back into DNA, and `protein` reads the
 * bases in frame from the first base given.
 */
export function asForm(seq: string, form: SequenceForm): string {
  const bases = seq.toUpperCase();
  switch (form) {
    case 'bases': return bases;
    case 'reverseComplement': return reverseComplement(bases);
    case 'complement': return reverseComplement(bases).split('').reverse().join('');
    case 'rna': return bases.replace(/T/g, 'U');
    case 'cdna': return bases.replace(/U/g, 'T');
    case 'protein': return translate(bases.replace(/U/g, 'T'));
  }
}

/** The selected bases of a document in the form asked for. */
export function selectionAs(doc: DnaSequence, start: number, end: number, form: SequenceForm): string {
  return asForm(subsequence(doc, start, end), form);
}

const THREE_LETTER: Record<string, string> = {
  A: 'Ala', R: 'Arg', N: 'Asn', D: 'Asp', C: 'Cys', E: 'Glu', Q: 'Gln', G: 'Gly',
  H: 'His', I: 'Ile', L: 'Leu', K: 'Lys', M: 'Met', F: 'Phe', P: 'Pro', S: 'Ser',
  T: 'Thr', W: 'Trp', Y: 'Tyr', V: 'Val', '*': 'Ter', X: 'Xaa',
};

/** A protein written with three-letter residue codes, for example MetLysTer. */
export function threeLetter(protein: string): string {
  let out = '';
  for (const residue of protein) out += THREE_LETTER[residue] ?? 'Xaa';
  return out;
}

/** The choices under "Copy special", in the order they are offered. */
export type CopySpecial =
  | 'reverseComplement' | 'complement' | 'translation' | 'translation3' | 'translationReverse' | 'rna' | 'fasta';

export const COPY_SPECIAL_LABELS: Record<CopySpecial, string> = {
  reverseComplement: 'Reverse complement',
  complement: 'Complement',
  translation: 'Translation (one-letter)',
  translation3: 'Translation (three-letter)',
  translationReverse: 'Translation of reverse strand',
  rna: 'RNA',
  fasta: 'FASTA',
};

/**
 * The selected bases in a copy-special form. Translations read in frame from
 * the first selected base; a trailing partial codon is left out.
 */
export function copySpecial(bases: string, form: CopySpecial, name = 'selection'): string {
  const seq = bases.toUpperCase();
  switch (form) {
    case 'reverseComplement': return reverseComplement(seq);
    case 'complement': return asForm(seq, 'complement');
    case 'translation': return translate(seq);
    case 'translation3': return threeLetter(translate(seq));
    case 'translationReverse': return translate(reverseComplement(seq));
    case 'rna': return seq.replace(/T/g, 'U');
    case 'fasta': return `>${name}\n${(seq.match(/.{1,60}/g) ?? []).join('\n')}\n`;
  }
}

/** Letters a DNA sequence may hold: the four bases and the IUPAC ambiguity codes. */
const NUCLEOTIDE = /^[ACGTRYSWKMBDHVN]*$/;

/**
 * Text from the clipboard turned into bases to paste. FASTA header lines,
 * numbers, spaces and line breaks are dropped, and U is read as T. Anything
 * else that is not a base is refused rather than silently thrown away.
 */
export function cleanPastedBases(text: string): { bases: string; rejected: string } {
  const body = text
    .split(/\r?\n/)
    .filter((line) => !line.trimStart().startsWith('>'))
    .join('')
    .replace(/[\s\d/*-]/g, '')
    .toUpperCase()
    .replace(/U/g, 'T');
  if (NUCLEOTIDE.test(body)) return { bases: body, rejected: '' };
  const rejected = [...new Set(body.replace(/[ACGTRYSWKMBDHVN]/g, ''))].join('');
  return { bases: '', rejected };
}
