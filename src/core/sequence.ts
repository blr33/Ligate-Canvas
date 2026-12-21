import type { DnaSequence, Feature, Strand, Topology } from './types';

const COMPLEMENT: Record<string, string> = {
  A: 'T', T: 'A', G: 'C', C: 'G', U: 'A',
  R: 'Y', Y: 'R', S: 'S', W: 'W', K: 'M', M: 'K',
  B: 'V', V: 'B', D: 'H', H: 'D', N: 'N', '-': '-',
};

/** IUPAC ambiguity codes expanded to the bases they stand for. */
export const IUPAC: Record<string, string> = {
  A: 'A', C: 'C', G: 'G', T: 'T', U: 'T',
  R: 'AG', Y: 'CT', S: 'CG', W: 'AT', K: 'GT', M: 'AC',
  B: 'CGT', D: 'AGT', H: 'ACT', V: 'ACG', N: 'ACGT',
};

export function normalizeSeq(raw: string): string {
  return raw.replace(/[^A-Za-z-]/g, '').toUpperCase();
}

export function complement(seq: string): string {
  let out = '';
  for (const ch of seq) out += COMPLEMENT[ch] ?? 'N';
  return out;
}

export function reverseComplement(seq: string): string {
  let out = '';
  for (let i = seq.length - 1; i >= 0; i--) out += COMPLEMENT[seq[i] as string] ?? 'N';
  return out;
}

/** Fraction of G and C bases, ignoring ambiguity codes. */
export function gcContent(seq: string): number {
  let gc = 0;
  let total = 0;
  for (const ch of seq) {
    if (ch === 'G' || ch === 'C') gc++;
    if (ch === 'A' || ch === 'T' || ch === 'U' || ch === 'G' || ch === 'C') total++;
  }
  return total === 0 ? 0 : gc / total;
}

/**
 * Read bases from `start` (inclusive) to `end` (exclusive). On a circular
 * sequence the range may run past the end and wrap round to the origin.
 */
export function subsequence(s: DnaSequence, start: number, end: number): string {
  const n = s.seq.length;
  if (n === 0) return '';
  if (s.topology === 'linear') {
    return s.seq.slice(Math.max(0, start), Math.min(n, end));
  }
  const from = ((start % n) + n) % n;
  const length = Math.max(0, Math.min(end - start, n));
  if (from + length <= n) return s.seq.slice(from, from + length);
  return s.seq.slice(from) + s.seq.slice(0, from + length - n);
}

/** Move the numbering origin of a circular sequence to `position`. */
export function setOrigin(s: DnaSequence, position: number): DnaSequence {
  const n = s.seq.length;
  if (s.topology !== 'circular' || n === 0) return s;
  const p = ((position % n) + n) % n;
  if (p === 0) return s;
  const shift = (x: number) => ((x - p) % n + n) % n;
  return {
    ...s,
    seq: s.seq.slice(p) + s.seq.slice(0, p),
    primers:s.primers.map(primer=>{
      if(!primer.site)return primer;
      const edge=shift(primer.site.edge);
      return {...primer,site:{...primer.site,edge:edge===0&&primer.site.strand===1?n:edge}};
    }),
    features: s.features.map((f) => {
      const start = shift(f.start);
      const length = f.end - f.start;
      return { ...f, start, end: start + length, wraps: start + length > n };
    }),
  };
}

export function reverseComplementRecord(s: DnaSequence): DnaSequence {
  const n = s.seq.length;
  return {
    ...s,
    seq: reverseComplement(s.seq),
    primers:s.primers.map(p=>p.site?{...p,site:{edge:n-p.site.edge,strand:p.site.strand===1?-1:1}}:p),
    features: s.features.map((f) => ({
      ...f,
      start: n - f.end,
      end: n - f.start,
      strand: (f.strand === 1 ? -1 : 1) as Strand,
    })),
  };
}

export function setTopology(s: DnaSequence, topology: Topology): DnaSequence {
  if (s.topology === topology) return s;
  return { ...s, topology };
}

export const CODON_TABLE: Record<string, string> = {
  TTT: 'F', TTC: 'F', TTA: 'L', TTG: 'L', CTT: 'L', CTC: 'L', CTA: 'L', CTG: 'L',
  ATT: 'I', ATC: 'I', ATA: 'I', ATG: 'M', GTT: 'V', GTC: 'V', GTA: 'V', GTG: 'V',
  TCT: 'S', TCC: 'S', TCA: 'S', TCG: 'S', CCT: 'P', CCC: 'P', CCA: 'P', CCG: 'P',
  ACT: 'T', ACC: 'T', ACA: 'T', ACG: 'T', GCT: 'A', GCC: 'A', GCA: 'A', GCG: 'A',
  TAT: 'Y', TAC: 'Y', TAA: '*', TAG: '*', CAT: 'H', CAC: 'H', CAA: 'Q', CAG: 'Q',
  AAT: 'N', AAC: 'N', AAA: 'K', AAG: 'K', GAT: 'D', GAC: 'D', GAA: 'E', GAG: 'E',
  TGT: 'C', TGC: 'C', TGA: '*', TGG: 'W', CGT: 'R', CGC: 'R', CGA: 'R', CGG: 'R',
  AGT: 'S', AGC: 'S', AGA: 'R', AGG: 'R', GGT: 'G', GGC: 'G', GGA: 'G', GGG: 'G',
};

export function translate(seq: string): string {
  if (seq.includes('U')) seq=seq.replaceAll('U','T');
  let out = '';
  for (let i = 0; i + 3 <= seq.length; i += 3) {
    out += CODON_TABLE[seq.slice(i, i + 3)] ?? 'X';
  }
  return out;
}

let counter = 0;
export function newId(prefix = 'id'): string {
  counter += 1;
  return `${prefix}_${Date.now().toString(36)}_${counter.toString(36)}`;
}

export function emptySequence(name = 'Untitled'): DnaSequence {
  return {
    id: newId('seq'),
    name,
    seq: '',
    topology: 'circular',
    features: [],
    primers: [],
    history: [],
  };
}

/** Sort features so that enclosing features are drawn before the ones inside them. */
export function sortFeatures(features: Feature[]): Feature[] {
  return [...features].sort((a, b) => (b.end - b.start) - (a.end - a.start) || a.start - b.start);
}
