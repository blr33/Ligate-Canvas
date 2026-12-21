import type { DnaSequence, Strand } from './types';
import { CODON_TABLE, reverseComplement, subsequence, translate } from './sequence';

export interface Orf {
  start: number;
  end: number;
  strand: Strand;
  frame: 0 | 1 | 2;
  protein: string;
}

export interface OrfOptions {
  /** Shortest open reading frame to report, in amino acids. */
  minAminoAcids?: number;
  /** Require an ATG start codon. */
  requireStart?: boolean;
}

/**
 * Find open reading frames on both strands. Positions are always given in the
 * coordinates of the forward strand, so a frame on the reverse strand still reads
 * `start` to `end` left to right. On a circular sequence a frame that runs across
 * the origin is found as well, and is reported with `end` before `start`.
 */
export function findOrfs(s: DnaSequence, opts: OrfOptions = {}): Orf[] {
  const minAA = opts.minAminoAcids ?? 50;
  const requireStart = opts.requireStart ?? true;
  const n = s.seq.length;
  if (n < 3) return [];

  const circular = s.topology === 'circular';
  // Reading the sequence twice lets a frame run past the origin and back; nothing
  // longer than one turn of the plasmid is a real frame.
  const forward = circular ? s.seq + s.seq : s.seq;
  const reverse = reverseComplement(forward);
  const out: Orf[] = [];
  const seen = new Set<string>();

  for (const strand of [1, -1] as Strand[]) {
    const text = strand === 1 ? forward : reverse;
    for (const frame of [0, 1, 2] as const) {
      let open: number | null = requireStart ? null : frame;
      for (let i = frame; i + 3 <= text.length; i += 3) {
        const codon = text.slice(i, i + 3);
        const aa = CODON_TABLE[codon];
        if (requireStart && open === null) {
          if (codon === 'ATG') open = i;
          continue;
        }
        if (aa !== '*' || open === null) continue;

        const from = open;
        const to = i + 3;
        open = requireStart ? null : to;
        // Only frames that begin in the first turn are real; the rest are the
        // same frames found again in the repeated copy.
        if (from >= n || to - from > n) continue;
        if ((to - from) / 3 - 1 < minAA) continue;

        // Positions on the reverse strand are counted from the other end.
        const start = strand === 1 ? from : textLength(n, circular) - to;
        const end = strand === 1 ? to : textLength(n, circular) - from;
        out.push({
          start: start % n,
          end: end % n || n,
          strand,
          frame,
          protein: translate(text.slice(from, to)),
        });
      }
    }
  }

  // A frame found in both copies of a circular sequence appears twice.
  return out
    .filter((o) => {
      const key = `${o.start}:${o.end}:${o.strand}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .sort((a, b) => a.start - b.start || a.strand - b.strand);
}

const textLength = (n: number, circular: boolean) => (circular ? n * 2 : n);

/** Translation of the three reading frames on one strand, as a string per frame. */
export function frameTranslations(s: DnaSequence, strand: Strand): [string, string, string] {
  const text = strand === 1 ? s.seq : reverseComplement(s.seq);
  return [0, 1, 2].map((f) => translate(text.slice(f))) as [string, string, string];
}

/** Translate a selected region, honouring the strand. */
export function translateRegion(s: DnaSequence, start: number, end: number, strand: Strand): string {
  const region = subsequence(s, start, end);
  return translate(strand === 1 ? region : reverseComplement(region));
}

/**
 * The amino acids of one reading frame, laid out one character per base for a
 * slice of the sequence, so the letters sit under the codons they come from.
 * The letter is placed on the middle base of its codon, as sequence editors do.
 */
export function frameRow(s: DnaSequence, lineStart: number, width: number, frame: 0 | 1 | 2, strand: Strand): string {
  const n = s.seq.length;
  const cells = new Array<string>(width).fill(' ');
  if (n < 3) return cells.join('');

  // Codon boundaries are counted from the end of the sequence on the reverse strand.
  const first = strand === 1 ? frame : (n - frame) % 3;
  const start = lineStart - ((lineStart - first) % 3 + 3) % 3;

  for (let at = start; at < lineStart + width; at += 3) {
    if (at < 0 || at + 3 > n) continue;
    const codon = s.seq.slice(at, at + 3).replace(/U/g, 'T');
    const aa = CODON_TABLE[strand === 1 ? codon : reverseComplement(codon)];
    const column = at + 1 - lineStart;
    if (aa && column >= 0 && column < width) cells[column] = aa;
  }
  return cells.join('');
}
