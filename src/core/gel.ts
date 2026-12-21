/**
 * Agarose gel simulation.
 *
 * DNA driven through an agarose gel separates by size: short fragments travel
 * further, and over the useful range the distance moved falls roughly with the
 * logarithm of the fragment's length. That relationship is what makes a gel
 * readable, and it is what this models. It predicts where bands will sit relative
 * to one another, not the exact millimetres of a particular run, which depend on
 * the gel, the voltage and the time.
 */

import type { Enzyme } from './enzymes';
import { digest } from './cloning';
import type { DnaSequence } from './types';

export interface Band {
  /** Fragment length in base pairs. */
  length: number;
  /** How many fragments of this length are in the lane. */
  count: number;
  /** Distance travelled, 0 at the well and 1 at the far end of the gel. */
  distance: number;
}

export interface Lane {
  name: string;
  bands: Band[];
  /** Set when the enzymes do not cut, so the lane holds the uncut sequence. */
  uncut?: boolean;
}

/** A standard 1 kb ladder, in base pairs. */
export const LADDER_1KB = [10000, 8000, 6000, 5000, 4000, 3000, 2000, 1500, 1000, 500];
/** A standard 100 bp ladder, in base pairs. */
export const LADDER_100BP = [1500, 1000, 900, 800, 700, 600, 500, 400, 300, 200, 100];

export interface GelOptions {
  /** Agarose percentage. A higher percentage separates short fragments better. */
  percent?: number;
  /** Bands outside the gel's useful range are placed at its ends. */
  ladder?: number[];
}

/**
 * Where a fragment of this length sits, as a fraction of the gel's length.
 *
 * A given agarose percentage resolves a particular window of sizes: roughly
 * 0.5–10 kb at 0.8%, 0.1–3 kb at 2%. Inside that window the position follows the
 * logarithm of the length. Outside it, fragments pile up at the well or run off
 * the end, and the model says so by flattening at 0.05 and 0.95.
 */
export function migration(length: number, percent = 1): number {
  // The window either side of the percentage, as decades of base pairs.
  const top = Math.log10(20000 / Math.max(0.4, percent) ** 1.6);
  const bottom = Math.log10(60 / Math.max(0.4, percent) ** 0.4);
  const span = top - bottom;
  const at = Math.log10(Math.max(1, length));
  // Longest at the top of the gel, shortest at the bottom.
  const fraction = (top - at) / span;
  return Math.min(0.95, Math.max(0.05, 0.05 + fraction * 0.9));
}

function bandsFromLengths(lengths: number[], percent: number): Band[] {
  const counts = new Map<number, number>();
  for (const length of lengths) counts.set(length, (counts.get(length) ?? 0) + 1);
  return [...counts.entries()]
    .sort(([a], [b]) => b - a)
    .map(([length, count]) => ({ length, count, distance: migration(length, percent) }));
}

/** A ladder lane. */
export function ladderLane(sizes: number[] = LADDER_1KB, percent = 1): Lane {
  return { name: 'Ladder', bands: bandsFromLengths(sizes, percent) };
}

/**
 * One lane per digest. A circular sequence that nothing cuts stays circular, and
 * runs as a single band; its apparent size on a real gel depends on its
 * supercoiling, so the lane is marked as uncut rather than given a false size.
 */
export function digestLane(doc: DnaSequence, enzymes: Enzyme[], percent = 1): Lane {
  const name = enzymes.length === 0 ? 'Uncut' : enzymes.map((e) => e.name).join(' + ');
  const fragments = digest(doc, enzymes);
  const lengths = fragments.map((f) => f.seq.length + f.left.overhang.length);
  const uncut = enzymes.length === 0 || fragments.length <= 1;
  return {
    name,
    bands: bandsFromLengths(lengths.length > 0 ? lengths : [doc.seq.length], percent),
    ...(uncut ? { uncut: true } : {}),
  };
}

/** The whole gel: a ladder, the uncut sequence, and one lane per digest. */
export function simulateGel(doc: DnaSequence, digests: Enzyme[][], options: GelOptions = {}): Lane[] {
  const percent = options.percent ?? 1;
  return [
    ladderLane(options.ladder ?? LADDER_1KB, percent),
    digestLane(doc, [], percent),
    ...digests.map((enzymes) => digestLane(doc, enzymes, percent)),
  ];
}
