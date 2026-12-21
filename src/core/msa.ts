/**
 * Multiple alignment.
 *
 * Two jobs are wanted of an alignment in a cloning app, and they are not the
 * same job. Checking a construct means laying sequencing reads against a
 * reference you already have, which is what `alignReadsToTemplate` does.
 * Comparing sequences to each other, with no reference, is the usual multiple
 * sequence alignment, and `progressiveMsa` does that with a guide tree, the
 * way Clustal and MAFFT do, although it is a plainer implementation than
 * either and is not either of them.
 */

import { alignRead, type ReadAlignment, type SangerRead } from './sanger';
import { newId } from './sequence';
import type { DnaSequence } from './types';

/** A base the read does not cover, as against a gap, which it does. */
export const NOT_COVERED = ' ';
export const GAP = '-';

export interface AlignedRow {
  id: string;
  name: string;
  /** One character per column: a base, a gap, or a space for no coverage. */
  aligned: string;
  /** Which strand the read came from, where that is known. */
  strand?: 1 | -1;
  /** Identity over the columns this row covers, 0 to 1. */
  identity: number;
  /** First and last column this row covers. */
  from: number;
  to: number;
}

export interface MultipleAlignment {
  id: string;
  name: string;
  /** When Ligate built it. */
  createdAt: string;
  /** When the sequencing run was done, which the user sets. */
  runAt?: string;
  method: 'template' | 'progressive';
  referenceName: string;
  columns: number;
  /** Row 0 is the reference. */
  rows: AlignedRow[];
  /** Template position of each column, for the ruler. Null for an insertion. */
  positions: Array<number | null>;
  problems: string[];
}

/* ------------------------------------------------------------------ *
 * Reads against a reference
 * ------------------------------------------------------------------ */

function identityOf(reference: string, row: string): { identity: number; from: number; to: number } {
  let same = 0;
  let counted = 0;
  let from = -1;
  let to = -1;
  for (let i = 0; i < row.length; i++) {
    const base = row[i];
    if (base === undefined || base === NOT_COVERED) continue;
    if (from < 0) from = i;
    to = i;
    counted++;
    if (base === reference[i]) same++;
  }
  return { identity: counted === 0 ? 0 : same / counted, from: Math.max(0, from), to: Math.max(0, to) };
}

/**
 * Lay reads against a reference in one set of columns. Where a read carries
 * bases the reference lacks, a column is opened for them and every other row
 * is given a gap there, so the columns still line up across all the reads.
 */
export function alignReadsToTemplate(
  doc: DnaSequence,
  reads: SangerRead[],
  options: { name?: string; runAt?: string } = {},
): MultipleAlignment {
  const problems: string[] = [];
  const placed: Array<{ read: SangerRead; alignment: ReadAlignment }> = [];
  for (const read of reads) {
    const alignment = alignRead(doc, read);
    if (alignment) placed.push({ read, alignment });
    else problems.push(`${read.name} does not match ${doc.name}, so it was left out.`);
  }

  const n = doc.seq.length;
  // How many extra columns each template position needs in front of it.
  const insertions = new Map<number, number>();
  for (const { alignment } of placed) {
    // An insertion belongs in front of the next template base, so a run of
    // them is only counted once the base that follows it is known.
    let run = 0;
    for (const column of alignment.columns) {
      if (column.position === null) {
        run++;
        continue;
      }
      if (run > 0) {
        const have = insertions.get(column.position) ?? 0;
        if (run > have) insertions.set(column.position, run);
        run = 0;
      }
    }
  }

  // The column layout: for each template base, its insertions and then itself.
  const positions: Array<number | null> = [];
  const columnOf = new Int32Array(n);
  const referenceChars: string[] = [];
  for (let p = 0; p < n; p++) {
    const extra = insertions.get(p) ?? 0;
    for (let k = 0; k < extra; k++) {
      positions.push(null);
      referenceChars.push(GAP);
    }
    columnOf[p] = positions.length;
    positions.push(p);
    referenceChars.push(doc.seq[p] as string);
  }
  const columns = positions.length;
  const reference = referenceChars.join('');

  const rows: AlignedRow[] = [{
    id: doc.id,
    name: doc.name,
    aligned: reference,
    identity: 1,
    from: 0,
    to: Math.max(0, columns - 1),
  }];

  for (const { read, alignment } of placed) {
    const cells = new Array<string>(columns).fill(NOT_COVERED);
    let pending: string[] = [];
    for (const column of alignment.columns) {
      if (column.position === null) {
        pending.push(column.readBase);
        continue;
      }
      const at = columnOf[column.position] as number;
      // The extra bases go in the columns opened in front of this one, next
      // to it, so they read as one piece with the base that follows them.
      for (const [k, base] of pending.entries()) {
        const where = at - pending.length + k;
        if (where >= 0) cells[where] = base;
      }
      pending = [];
      cells[at] = column.readBase;
    }
    const aligned = cells.join('');
    const measured = identityOf(reference, aligned);
    rows.push({
      id: read.id,
      name: read.name,
      aligned,
      strand: alignment.strand,
      identity: measured.identity,
      from: measured.from,
      to: measured.to,
    });
  }

  return {
    id: newId('aln'),
    name: options.name ?? `${doc.name} sequencing`,
    createdAt: new Date().toISOString(),
    ...(options.runAt === undefined ? {} : { runAt: options.runAt }),
    method: 'template',
    referenceName: doc.name,
    columns,
    rows,
    positions,
    problems,
  };
}

/* ------------------------------------------------------------------ *
 * Progressive alignment, with no reference
 * ------------------------------------------------------------------ */

const MATCH = 2;
const MISMATCH = -3;
const GAP_PENALTY = -5;

/** Distance from shared words: two sequences sharing few k-mers are far apart. */
export function kmerDistance(a: string, b: string, k = 7): number {
  if (a.length < k || b.length < k) return 1;
  const counts = new Map<string, number>();
  for (let i = 0; i + k <= a.length; i++) {
    const word = a.slice(i, i + k);
    counts.set(word, (counts.get(word) ?? 0) + 1);
  }
  let shared = 0;
  for (let i = 0; i + k <= b.length; i++) {
    const word = b.slice(i, i + k);
    const have = counts.get(word) ?? 0;
    if (have > 0) {
      shared++;
      counts.set(word, have - 1);
    }
  }
  const possible = Math.min(a.length, b.length) - k + 1;
  return possible <= 0 ? 1 : 1 - shared / possible;
}

type Profile = string[][];

function profileOf(rows: string[]): Profile {
  const length = rows[0]?.length ?? 0;
  const out: Profile = [];
  for (let i = 0; i < length; i++) out.push(rows.map((row) => row[i] as string));
  return out;
}

function columnScore(a: string[], b: string[]): number {
  let total = 0;
  for (const x of a) {
    for (const y of b) {
      if (x === GAP || y === GAP) total += GAP_PENALTY;
      else total += x === y ? MATCH : MISMATCH;
    }
  }
  return total / (a.length * b.length);
}

/** Needleman-Wunsch between two profiles, returning the merged rows. */
function alignProfiles(left: string[], right: string[]): string[] {
  const a = profileOf(left);
  const b = profileOf(right);
  const rows = a.length;
  const cols = b.length;
  const width = cols + 1;
  const score = new Float64Array((rows + 1) * width);
  const from = new Uint8Array((rows + 1) * width);
  const leftDepth = left.length;
  const rightDepth = right.length;

  for (let i = 1; i <= rows; i++) {
    score[i * width] = (score[(i - 1) * width] as number) + GAP_PENALTY * rightDepth;
    from[i * width] = 2;
  }
  for (let j = 1; j <= cols; j++) {
    score[j] = (score[j - 1] as number) + GAP_PENALTY * leftDepth;
    from[j] = 3;
  }
  for (let i = 1; i <= rows; i++) {
    for (let j = 1; j <= cols; j++) {
      const here = i * width + j;
      const diagonal = (score[here - width - 1] as number) + columnScore(a[i - 1] as string[], b[j - 1] as string[]);
      const up = (score[here - width] as number) + GAP_PENALTY;
      const sideways = (score[here - 1] as number) + GAP_PENALTY;
      let best = diagonal;
      let dir = 1;
      if (up > best) { best = up; dir = 2; }
      if (sideways > best) { best = sideways; dir = 3; }
      score[here] = best;
      from[here] = dir;
    }
  }

  const merged = new Array<string[]>(leftDepth + rightDepth).fill([]).map(() => [] as string[]);
  let i = rows;
  let j = cols;
  while (i > 0 || j > 0) {
    const dir = i === 0 ? 3 : j === 0 ? 2 : (from[i * width + j] as number);
    if (dir === 1) {
      for (let r = 0; r < leftDepth; r++) (merged[r] as string[]).push((left[r] as string)[i - 1] as string);
      for (let r = 0; r < rightDepth; r++) (merged[leftDepth + r] as string[]).push((right[r] as string)[j - 1] as string);
      i--; j--;
    } else if (dir === 2) {
      for (let r = 0; r < leftDepth; r++) (merged[r] as string[]).push((left[r] as string)[i - 1] as string);
      for (let r = 0; r < rightDepth; r++) (merged[leftDepth + r] as string[]).push(GAP);
      i--;
    } else {
      for (let r = 0; r < leftDepth; r++) (merged[r] as string[]).push(GAP);
      for (let r = 0; r < rightDepth; r++) (merged[leftDepth + r] as string[]).push((right[r] as string)[j - 1] as string);
      j--;
    }
  }
  return merged.map((row) => row.reverse().join(''));
}

interface Node {
  members: number[];
  rows: string[];
}

/** The order to join sequences in: closest pair first, as a guide tree does. */
export function guideOrder(sequences: string[]): Array<[number, number]> {
  const count = sequences.length;
  const distance: number[][] = [];
  for (let i = 0; i < count; i++) {
    distance.push([]);
    for (let j = 0; j < count; j++) {
      (distance[i] as number[])[j] = i === j ? 0 : kmerDistance(sequences[i] as string, sequences[j] as string);
    }
  }
  const clusters = sequences.map((_, i) => [i]);
  const alive = sequences.map(() => true);
  const joins: Array<[number, number]> = [];
  for (let step = 0; step + 1 < count; step++) {
    let best = Infinity;
    let x = -1;
    let y = -1;
    for (let i = 0; i < count; i++) {
      if (!alive[i]) continue;
      for (let j = i + 1; j < count; j++) {
        if (!alive[j]) continue;
        const d = (distance[i] as number[])[j] as number;
        if (d < best) { best = d; x = i; y = j; }
      }
    }
    if (x < 0 || y < 0) break;
    joins.push([x, y]);
    // Average linkage, the usual UPGMA rule.
    const sizeX = (clusters[x] as number[]).length;
    const sizeY = (clusters[y] as number[]).length;
    for (let k = 0; k < count; k++) {
      if (!alive[k] || k === x || k === y) continue;
      const merged = (((distance[x] as number[])[k] as number) * sizeX + ((distance[y] as number[])[k] as number) * sizeY) / (sizeX + sizeY);
      (distance[x] as number[])[k] = merged;
      (distance[k] as number[])[x] = merged;
    }
    clusters[x] = [...(clusters[x] as number[]), ...(clusters[y] as number[])];
    alive[y] = false;
  }
  return joins;
}

export interface ProgressiveOptions {
  name?: string;
  runAt?: string;
  /** Sequences longer than this are refused rather than left to grind. */
  maxLength?: number;
}

/**
 * Align several sequences to one another: a guide tree from word distances,
 * then the sequences joined profile by profile, closest pair first.
 */
export function progressiveMsa(
  sequences: Array<{ id: string; name: string; seq: string }>,
  options: ProgressiveOptions = {},
): MultipleAlignment {
  const maxLength = options.maxLength ?? 5000;
  const problems: string[] = [];
  const usable = sequences.filter((s) => s.seq.length > 0 && s.seq.length <= maxLength);
  for (const s of sequences) {
    if (s.seq.length > maxLength) {
      problems.push(`${s.name} is ${s.seq.length} bases, longer than the ${maxLength} this alignment will take. Align a region of it instead.`);
    }
  }

  if (usable.length < 2) {
    return {
      id: newId('aln'),
      name: options.name ?? 'Alignment',
      createdAt: new Date().toISOString(),
      method: 'progressive',
      referenceName: usable[0]?.name ?? '',
      columns: 0,
      rows: [],
      positions: [],
      problems: [...problems, 'An alignment needs at least two sequences.'],
    };
  }

  const nodes: Array<Node | undefined> = usable.map((s, i) => ({ members: [i], rows: [s.seq] }));
  for (const [x, y] of guideOrder(usable.map((s) => s.seq))) {
    const left = nodes[x];
    const right = nodes[y];
    if (!left || !right) continue;
    nodes[x] = { members: [...left.members, ...right.members], rows: alignProfiles(left.rows, right.rows) };
    nodes[y] = undefined;
  }
  const root = nodes.find((node): node is Node => node !== undefined) as Node;

  const columns = root.rows[0]?.length ?? 0;
  const reference = root.rows[0] as string;
  const rows: AlignedRow[] = root.members.map((member, r) => {
    const aligned = root.rows[r] as string;
    const measured = identityOf(reference, aligned);
    const source = usable[member] as { id: string; name: string };
    return { id: source.id, name: source.name, aligned, identity: measured.identity, from: measured.from, to: measured.to };
  });

  return {
    id: newId('aln'),
    name: options.name ?? `${rows[0]?.name ?? 'Alignment'} and ${rows.length - 1} more`,
    createdAt: new Date().toISOString(),
    ...(options.runAt === undefined ? {} : { runAt: options.runAt }),
    method: 'progressive',
    referenceName: rows[0]?.name ?? '',
    columns,
    rows,
    positions: new Array<number | null>(columns).fill(null),
    problems,
  };
}

/** The commonest base in each column, which is what a consensus row shows. */
export function consensusOf(alignment: MultipleAlignment): string {
  const out: string[] = [];
  for (let i = 0; i < alignment.columns; i++) {
    const counts = new Map<string, number>();
    for (const row of alignment.rows) {
      const base = row.aligned[i];
      if (base === undefined || base === NOT_COVERED) continue;
      counts.set(base, (counts.get(base) ?? 0) + 1);
    }
    let best = NOT_COVERED;
    let bestCount = 0;
    for (const [base, count] of counts) {
      if (count > bestCount || (count === bestCount && base < best)) { best = base; bestCount = count; }
    }
    out.push(best);
  }
  return out.join('');
}

/** Columns where the rows do not all agree, which are the ones worth reading. */
export function disagreements(alignment: MultipleAlignment): number[] {
  const out: number[] = [];
  const reference = alignment.rows[0]?.aligned ?? '';
  for (let i = 0; i < alignment.columns; i++) {
    for (let r = 1; r < alignment.rows.length; r++) {
      const base = (alignment.rows[r] as AlignedRow).aligned[i];
      if (base === undefined || base === NOT_COVERED) continue;
      if (base !== reference[i]) { out.push(i); break; }
    }
  }
  return out;
}
