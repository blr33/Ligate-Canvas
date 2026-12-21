/**
 * Sanger sequencing reads: reading trace files, trimming them, and aligning
 * them to a plasmid.
 *
 * A Sanger read is a few hundred to about a thousand bases long, it is noisy
 * at both ends, and it may come from either strand. The job here is to find
 * where it sits on the plasmid and to say exactly where it disagrees, so that
 * a real mutation can be told apart from a bad base call.
 */

import { normalizeSeq, reverseComplement, subsequence } from './sequence';
import type { DnaSequence, Strand } from './types';

export interface TraceChannels {
  A: number[];
  C: number[];
  G: number[];
  T: number[];
}

export interface SangerRead {
  id: string;
  name: string;
  /** Upper-case base calls. */
  seq: string;
  /** Phred quality per base call. Empty when the file does not carry any. */
  quality: number[];
  /** The four dye traces, when the file is a chromatogram. */
  traces?: TraceChannels;
  /** Index into the trace arrays of the peak for each base call. */
  peaks?: number[];
  /** Where the read came from, for messages the user reads. */
  source: 'ab1' | 'text';
}

/* ------------------------------------------------------------------ *
 * ABIF (.ab1) files
 * ------------------------------------------------------------------ */

interface AbifEntry {
  name: string;
  number: number;
  elementType: number;
  elementSize: number;
  numElements: number;
  dataSize: number;
  dataOffset: number;
  /** Where this entry sits in the file, needed to read values held inline. */
  at: number;
}

const ABIF_HEADER = 0x41424946; // 'ABIF'
const DIR_ENTRY_SIZE = 28;

function readEntry(view: DataView, at: number): AbifEntry {
  let name = '';
  for (let i = 0; i < 4; i++) name += String.fromCharCode(view.getUint8(at + i));
  return {
    name,
    number: view.getInt32(at + 4),
    elementType: view.getInt16(at + 8),
    elementSize: view.getInt16(at + 10),
    numElements: view.getInt32(at + 12),
    dataSize: view.getInt32(at + 16),
    dataOffset: view.getInt32(at + 20),
    at,
  };
}

/** True when these bytes look like an ABIF chromatogram. */
export function isAb1(bytes: Uint8Array): boolean {
  if (bytes.length < 128) return false;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  return view.getUint32(0) === ABIF_HEADER;
}

function abifDirectory(view: DataView): Map<string, AbifEntry> {
  const root = readEntry(view, 6);
  const out = new Map<string, AbifEntry>();
  for (let i = 0; i < root.numElements; i++) {
    const at = root.dataOffset + i * DIR_ENTRY_SIZE;
    if (at + DIR_ENTRY_SIZE > view.byteLength) break;
    const entry = readEntry(view, at);
    out.set(`${entry.name}${entry.number}`, entry);
  }
  return out;
}

/**
 * Where an entry's bytes start. Values of four bytes or fewer are held in the
 * offset field itself rather than elsewhere in the file.
 */
function entryStart(entry: AbifEntry): { inline: boolean; offset: number } {
  return entry.dataSize <= 4 ? { inline: true, offset: 20 } : { inline: false, offset: entry.dataOffset };
}

function entryBytes(view: DataView, entry: AbifEntry): Uint8Array | undefined {
  const where = entryStart(entry);
  const start = where.inline ? entry.at + where.offset : where.offset;
  if (start < 0 || entry.dataSize < 0 || start + entry.dataSize > view.byteLength) return undefined;
  return new Uint8Array(view.buffer, view.byteOffset + start, entry.dataSize);
}

function readShorts(bytes: Uint8Array): number[] {
  const out: number[] = [];
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  for (let i = 0; i + 1 < bytes.byteLength; i += 2) out.push(view.getInt16(i));
  return out;
}

function readChars(bytes: Uint8Array): string {
  let out = '';
  for (const b of bytes) out += String.fromCharCode(b);
  return out;
}

/** A Pascal string: the first byte is the length. */
function readPString(bytes: Uint8Array): string {
  if (bytes.byteLength === 0) return '';
  const length = Math.min(bytes[0] as number, bytes.byteLength - 1);
  return readChars(bytes.subarray(1, 1 + length));
}

/**
 * Read an ABIF chromatogram. `name` is used only when the file carries no
 * sample name of its own.
 */
export function parseAb1(bytes: Uint8Array, name = 'read'): SangerRead {
  if (!isAb1(bytes)) throw new Error('This file is not an ABI chromatogram.');
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const dir = abifDirectory(view);

  const get = (key: string): Uint8Array | undefined => {
    const entry = dir.get(key);
    return entry ? entryBytes(view, entry) : undefined;
  };

  const basesBytes = get('PBAS2') ?? get('PBAS1');
  if (!basesBytes) throw new Error('This chromatogram carries no base calls.');
  const seq = normalizeSeq(readChars(basesBytes));

  const qualityBytes = get('PCON2') ?? get('PCON1');
  const quality = qualityBytes ? Array.from(qualityBytes) : [];

  const peakBytes = get('PLOC2') ?? get('PLOC1');
  const peaks = peakBytes ? readShorts(peakBytes) : undefined;

  // FWO_ gives the base each of the four data channels belongs to.
  const orderBytes = get('FWO_1');
  const order = orderBytes ? readChars(orderBytes).toUpperCase() : 'GATC';
  const traces: TraceChannels = { A: [], C: [], G: [], T: [] };
  let gotTraces = false;
  for (let i = 0; i < 4; i++) {
    const channel = get(`DATA${9 + i}`);
    const base = order[i];
    if (!channel || base === undefined) continue;
    if (base === 'A' || base === 'C' || base === 'G' || base === 'T') {
      traces[base] = readShorts(channel);
      gotTraces = true;
    }
  }

  const sample = get('SMPL1');
  const sampleName = sample ? readPString(sample).trim() : '';

  return {
    id: `read-${Math.random().toString(36).slice(2, 10)}`,
    name: sampleName || name,
    seq,
    quality: quality.length === seq.length ? quality : [],
    traces: gotTraces ? traces : undefined,
    peaks: peaks && peaks.length === seq.length ? peaks : undefined,
    source: 'ab1',
  };
}

/** Read a FASTA file, or a file that is nothing but bases. */
export function parseTextRead(text: string, name = 'read'): SangerRead {
  const lines = text.split(/\r?\n/);
  let readName = name;
  const parts: string[] = [];
  for (const line of lines) {
    if (line.startsWith('>')) {
      if (parts.length > 0) break; // only the first record
      readName = line.slice(1).trim() || name;
      continue;
    }
    parts.push(line);
  }
  const seq = normalizeSeq(parts.join('')).replace(/-/g, '');
  if (seq.length === 0) throw new Error('No bases were found in this file.');
  return {
    id: `read-${Math.random().toString(36).slice(2, 10)}`,
    name: readName,
    seq,
    quality: [],
    source: 'text',
  };
}

/** Read whichever of the two formats these bytes are. */
export function parseRead(bytes: Uint8Array, name = 'read'): SangerRead {
  if (isAb1(bytes)) return parseAb1(bytes, name);
  return parseTextRead(new TextDecoder().decode(bytes), name);
}

/* ------------------------------------------------------------------ *
 * Trimming
 * ------------------------------------------------------------------ */

export interface TrimResult {
  start: number;
  end: number;
  /** Set when trimming found nothing worth keeping. */
  empty: boolean;
}

/**
 * Cut the unreliable ends off a read. A window is slid along the read to find
 * the stretch whose average quality clears the threshold, and then the two
 * ends are pulled in one base at a time while the base itself is below the
 * threshold, so that a run of bad calls at the boundary of the window is not
 * carried along with it. A read with no quality scores is kept whole.
 */
export function trimRead(read: SangerRead, minQuality = 20, window = 20): TrimResult {
  const n = read.seq.length;
  if (read.quality.length !== n || n === 0) return { start: 0, end: n, empty: n === 0 };
  const w = Math.min(window, n);
  let total = 0;
  for (let i = 0; i < w; i++) total += read.quality[i] as number;
  let first = -1;
  let last = -1;
  for (let i = 0; i + w <= n; i++) {
    if (i > 0) total += (read.quality[i + w - 1] as number) - (read.quality[i - 1] as number);
    if (total / w >= minQuality) {
      if (first < 0) first = i;
      last = i + w;
    }
  }
  if (first < 0) return { start: 0, end: 0, empty: true };
  let start = first;
  let end = last;
  while (start < end && (read.quality[start] as number) < minQuality) start++;
  while (end > start && (read.quality[end - 1] as number) < minQuality) end--;
  return { start, end, empty: end <= start };
}

/* ------------------------------------------------------------------ *
 * Alignment
 * ------------------------------------------------------------------ */

export interface AlignColumn {
  /** Template position, 0-based, or null for a base the template lacks. */
  position: number | null;
  templateBase: string;
  readBase: string;
  /** Index into the original read, or null for a base the read lacks. */
  readIndex: number | null;
  quality: number | null;
}

export type DifferenceKind = 'mismatch' | 'insertion' | 'deletion';

export interface Difference {
  kind: DifferenceKind;
  /** Template position; for an insertion, the position it sits before. */
  position: number;
  readIndex: number | null;
  templateBase: string;
  readBase: string;
  quality: number | null;
  /** True when the base call is weak enough to doubt. */
  lowQuality: boolean;
}

export interface ReadAlignment {
  readId: string;
  readName: string;
  strand: Strand;
  /** Template range covered, 0-based, end exclusive. May pass the origin. */
  start: number;
  end: number;
  wraps: boolean;
  /** The stretch of the original read that aligned, 0-based, end exclusive. */
  readStart: number;
  readEnd: number;
  matches: number;
  /** Matches divided by the length of the alignment, 0 to 1. */
  identity: number;
  differences: Difference[];
  columns: AlignColumn[];
}

export interface AlignOptions {
  minQuality?: number;
  trimWindow?: number;
  seedSize?: number;
  band?: number;
  minSeeds?: number;
  /** Below this Phred score a disagreement is called doubtful, not a change. */
  doubtfulBelow?: number;
}

const MATCH = 2;
const MISMATCH = -3;
const GAP = -5;

function seedDiagonal(template: string, read: string, k: number): { diagonal: number; hits: number } {
  if (read.length < k) return { diagonal: 0, hits: 0 };
  const index = new Map<string, number[]>();
  for (let i = 0; i + k <= template.length; i++) {
    const key = template.slice(i, i + k);
    const list = index.get(key);
    if (list) list.push(i);
    else index.set(key, [i]);
  }
  const counts = new Map<number, number>();
  const step = read.length > 2000 ? 3 : 1;
  for (let i = 0; i + k <= read.length; i += step) {
    const hits = index.get(read.slice(i, i + k));
    if (!hits || hits.length > 40) continue;
    for (const j of hits) {
      const d = j - i;
      counts.set(d, (counts.get(d) ?? 0) + 1);
    }
  }
  let best = 0;
  let bestCount = 0;
  // Diagonals within a few bases of each other are the same placement with an
  // indel in it, so they are counted together.
  for (const d of counts.keys()) {
    let total = 0;
    for (let o = -4; o <= 4; o++) total += counts.get(d + o) ?? 0;
    if (total > bestCount) {
      bestCount = total;
      best = d;
    }
  }
  return { diagonal: best, hits: bestCount };
}

/** The template bases from `start` for `length`, wrapping a circular plasmid. */
function templateWindow(doc: DnaSequence, start: number, length: number): { seq: string; start: number } {
  const n = doc.seq.length;
  if (doc.topology === 'linear') {
    const from = Math.max(0, Math.min(n, start));
    const to = Math.max(from, Math.min(n, start + length));
    return { seq: doc.seq.slice(from, to), start: from };
  }
  const from = ((start % n) + n) % n;
  return { seq: subsequence(doc, from, from + Math.min(length, n)), start: from };
}

interface LocalResult {
  score: number;
  columns: Array<{ col: number | null; row: number | null }>;
}

/** Smith-Waterman over a window, with linear gaps. */
function localAlign(windowSeq: string, read: string): LocalResult {
  const rows = read.length;
  const cols = windowSeq.length;
  if (rows === 0 || cols === 0) return { score: 0, columns: [] };
  const width = cols + 1;
  const score = new Int32Array((rows + 1) * width);
  const from = new Uint8Array((rows + 1) * width); // 0 stop, 1 diagonal, 2 up (read gap in template), 3 left
  let bestScore = 0;
  let bestAt = 0;
  for (let i = 1; i <= rows; i++) {
    const readBase = read[i - 1] as string;
    for (let j = 1; j <= cols; j++) {
      const here = i * width + j;
      const diag = (score[here - width - 1] as number) + (readBase === windowSeq[j - 1] ? MATCH : MISMATCH);
      const up = (score[here - width] as number) + GAP;
      const left = (score[here - 1] as number) + GAP;
      let best = 0;
      let dir = 0;
      if (diag > best) { best = diag; dir = 1; }
      if (up > best) { best = up; dir = 2; }
      if (left > best) { best = left; dir = 3; }
      score[here] = best;
      from[here] = dir;
      if (best > bestScore) { bestScore = best; bestAt = here; }
    }
  }
  const columns: Array<{ col: number | null; row: number | null }> = [];
  let at = bestAt;
  while (at > 0 && (from[at] as number) !== 0) {
    const i = Math.floor(at / width);
    const j = at - i * width;
    const dir = from[at] as number;
    if (dir === 1) {
      columns.push({ col: j - 1, row: i - 1 });
      at = at - width - 1;
    } else if (dir === 2) {
      columns.push({ col: null, row: i - 1 });
      at = at - width;
    } else {
      columns.push({ col: j - 1, row: null });
      at = at - 1;
    }
  }
  columns.reverse();
  return { score: bestScore, columns };
}

/**
 * Place one read on the plasmid. Returns undefined when the read cannot be
 * placed, which usually means it belongs to a different construct.
 */
export function alignRead(doc: DnaSequence, read: SangerRead, options: AlignOptions = {}): ReadAlignment | undefined {
  const {
    minQuality = 20,
    trimWindow = 20,
    seedSize = 12,
    band = 40,
    minSeeds = 3,
    doubtfulBelow = 20,
  } = options;
  const n = doc.seq.length;
  if (n === 0) return undefined;

  const trim = trimRead(read, minQuality, trimWindow);
  if (trim.empty || trim.end - trim.start < seedSize) return undefined;
  const trimmed = read.seq.slice(trim.start, trim.end);

  const searchSpace = doc.topology === 'circular' && n > seedSize
    ? doc.seq + doc.seq.slice(0, Math.min(n, trimmed.length + seedSize))
    : doc.seq;

  const forward = seedDiagonal(searchSpace, trimmed, seedSize);
  const reverse = seedDiagonal(searchSpace, reverseComplement(trimmed), seedSize);
  const useReverse = reverse.hits > forward.hits;
  const picked = useReverse ? reverse : forward;
  if (picked.hits < minSeeds) return undefined;

  const strand: Strand = useReverse ? -1 : 1;
  const oriented = useReverse ? reverseComplement(trimmed) : trimmed;
  const window = templateWindow(doc, picked.diagonal - band, oriented.length + 2 * band);
  const result = localAlign(window.seq, oriented);
  if (result.columns.length === 0) return undefined;

  /** Where a base of `oriented` sits in the original read. */
  const originalIndex = (i: number): number =>
    strand === 1 ? trim.start + i : trim.end - 1 - i;

  const columns: AlignColumn[] = [];
  const differences: Difference[] = [];
  let matches = 0;
  let firstPosition: number | undefined;
  let lastPosition: number | undefined;
  let firstRow: number | undefined;
  let lastRow: number | undefined;

  for (const column of result.columns) {
    const position = column.col === null
      ? null
      : doc.topology === 'circular'
        ? (window.start + column.col) % n
        : window.start + column.col;
    const readIndex = column.row === null ? null : originalIndex(column.row);
    const templateBase = column.col === null ? '-' : (window.seq[column.col] as string);
    const readBase = column.row === null ? '-' : (oriented[column.row] as string);
    const quality = column.row === null || read.quality.length === 0
      ? null
      : (read.quality[originalIndex(column.row)] as number) ?? null;

    columns.push({ position, templateBase, readBase, readIndex, quality });

    if (position !== null) {
      if (firstPosition === undefined) firstPosition = position;
      lastPosition = position;
    }
    if (column.row !== null) {
      if (firstRow === undefined) firstRow = column.row;
      lastRow = column.row;
    }

    if (templateBase === readBase) {
      matches++;
      continue;
    }
    const kind: DifferenceKind = column.col === null ? 'insertion' : column.row === null ? 'deletion' : 'mismatch';
    const atPosition = position ?? (lastPosition !== undefined ? (lastPosition + 1) % Math.max(1, n) : 0);
    differences.push({
      kind,
      position: atPosition,
      readIndex,
      templateBase,
      readBase,
      quality,
      lowQuality: quality !== null && quality < doubtfulBelow,
    });
  }

  if (firstPosition === undefined || lastPosition === undefined) return undefined;

  // Reads from the lower strand are traced right to left along the template,
  // so the first and last read bases are the other way round.
  const rowStart = firstRow ?? 0;
  const rowEnd = lastRow ?? 0;
  const readStart = strand === 1 ? originalIndex(rowStart) : originalIndex(rowEnd);
  const readEnd = (strand === 1 ? originalIndex(rowEnd) : originalIndex(rowStart)) + 1;

  const wraps = doc.topology === 'circular' && lastPosition < firstPosition;
  return {
    readId: read.id,
    readName: read.name,
    strand,
    start: firstPosition,
    end: wraps ? lastPosition + 1 + n : lastPosition + 1,
    wraps,
    readStart,
    readEnd,
    matches,
    identity: matches / result.columns.length,
    differences,
    columns,
  };
}

export interface CoverageGap {
  start: number;
  end: number;
}

export interface Coverage {
  /** Bases of the plasmid covered by at least one read. */
  covered: number;
  /** Bases covered by reads from both strands. */
  bothStrands: number;
  fraction: number;
  gaps: CoverageGap[];
}

/** How much of the plasmid the reads account for, and what they miss. */
export function coverageOf(doc: DnaSequence, alignments: ReadAlignment[]): Coverage {
  const n = doc.seq.length;
  const plus = new Uint8Array(n);
  const minus = new Uint8Array(n);
  for (const a of alignments) {
    for (let p = a.start; p < a.end; p++) {
      const at = ((p % n) + n) % n;
      if (a.strand === 1) plus[at] = 1;
      else minus[at] = 1;
    }
  }
  let covered = 0;
  let bothStrands = 0;
  const gaps: CoverageGap[] = [];
  let gapStart = -1;
  for (let i = 0; i < n; i++) {
    const any = plus[i] === 1 || minus[i] === 1;
    if (any) {
      covered++;
      if (plus[i] === 1 && minus[i] === 1) bothStrands++;
      if (gapStart >= 0) {
        gaps.push({ start: gapStart, end: i });
        gapStart = -1;
      }
    } else if (gapStart < 0) {
      gapStart = i;
    }
  }
  if (gapStart >= 0) gaps.push({ start: gapStart, end: n });
  return { covered, bothStrands, fraction: n === 0 ? 0 : covered / n, gaps };
}

/** One line of plain English describing how a read sits on the plasmid. */
export function describeAlignment(a: ReadAlignment): string {
  const where = `${a.start + 1}\u2013${a.end}`;
  const sense = a.strand === 1 ? 'top strand' : 'bottom strand';
  const percent = (a.identity * 100).toFixed(1);
  const changes = a.differences.filter((d) => !d.lowQuality).length;
  const doubtful = a.differences.length - changes;
  const parts = [`${sense}, ${where}, ${percent}% identical`];
  if (changes > 0) parts.push(`${changes} difference${changes === 1 ? '' : 's'}`);
  if (doubtful > 0) parts.push(`${doubtful} doubtful call${doubtful === 1 ? '' : 's'}`);
  if (changes === 0 && doubtful === 0) parts.push('no differences');
  return parts.join(', ');
}
