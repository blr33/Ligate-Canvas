import { describe, expect, it } from 'vitest';
import {
  alignRead,
  coverageOf,
  describeAlignment,
  isAb1,
  parseAb1,
  parseRead,
  parseTextRead,
  trimRead,
  type SangerRead,
} from '../sanger';
import { reverseComplement } from '../sequence';
import type { DnaSequence } from '../types';

/* ------------------------------------------------------------------ *
 * Fixtures
 * ------------------------------------------------------------------ */

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function randomSeq(length: number, seed = 7): string {
  const random = mulberry32(seed);
  let out = '';
  for (let i = 0; i < length; i++) out += 'ACGT'[Math.floor(random() * 4)];
  return out;
}

function plasmid(seq: string, topology: 'circular' | 'linear' = 'circular'): DnaSequence {
  return { id: 'p', name: 'test', seq, topology, features: [], primers: [], history: [] };
}

function read(seq: string, quality?: number[]): SangerRead {
  return {
    id: 'r1',
    name: 'read 1',
    seq,
    quality: quality ?? [],
    source: 'text',
  };
}

/** Build an ABIF file holding these base calls, qualities and traces. */
function makeAb1(seq: string, quality: number[], sample = 'sample A'): Uint8Array {
  const entries: Array<{ name: string; number: number; type: number; size: number; bytes: Uint8Array }> = [];

  const text = (s: string): Uint8Array => Uint8Array.from(s, (c) => c.charCodeAt(0));
  const shorts = (values: number[]): Uint8Array => {
    const out = new Uint8Array(values.length * 2);
    const view = new DataView(out.buffer);
    values.forEach((v, i) => view.setInt16(i * 2, v));
    return out;
  };

  entries.push({ name: 'PBAS', number: 2, type: 2, size: 1, bytes: text(seq) });
  entries.push({ name: 'PCON', number: 2, type: 2, size: 1, bytes: Uint8Array.from(quality) });
  entries.push({
    name: 'PLOC',
    number: 2,
    type: 4,
    size: 2,
    bytes: shorts(seq.split('').map((_, i) => 10 + i * 12)),
  });
  entries.push({ name: 'FWO_', number: 1, type: 2, size: 1, bytes: text('GATC') });
  // Channels are in FWO_ order: G, A, T, C.
  const trace = (base: string): number[] =>
    seq.split('').flatMap((b) => [0, b === base ? 1000 : 60, 0]);
  for (const [i, base] of ['G', 'A', 'T', 'C'].entries()) {
    entries.push({ name: 'DATA', number: 9 + i, type: 4, size: 2, bytes: shorts(trace(base)) });
  }
  entries.push({ name: 'SMPL', number: 1, type: 18, size: 1, bytes: Uint8Array.from([sample.length, ...text(sample)]) });

  const headerSize = 128;
  const dirOffset = headerSize;
  const dirSize = entries.length * 28;
  let dataAt = dirOffset + dirSize;
  const offsets = entries.map((e) => {
    if (e.bytes.byteLength <= 4) return -1;
    const at = dataAt;
    dataAt += e.bytes.byteLength;
    return at;
  });

  const file = new Uint8Array(dataAt);
  const view = new DataView(file.buffer);
  file.set(text('ABIF'), 0);
  view.setInt16(4, 101);

  // The root directory entry lives at offset 6 and describes the directory.
  const writeEntry = (at: number, name: string, number: number, type: number, size: number, count: number, dataSize: number, offset: number): void => {
    file.set(text(name), at);
    view.setInt32(at + 4, number);
    view.setInt16(at + 8, type);
    view.setInt16(at + 10, size);
    view.setInt32(at + 12, count);
    view.setInt32(at + 16, dataSize);
    view.setInt32(at + 20, offset);
    view.setInt32(at + 24, 0);
  };
  writeEntry(6, 'tdir', 1, 1023, 28, entries.length, dirSize, dirOffset);

  entries.forEach((e, i) => {
    const at = dirOffset + i * 28;
    const count = e.bytes.byteLength / e.size;
    const offset = offsets[i] as number;
    if (offset < 0) {
      // Four bytes or fewer are held in the offset field itself.
      writeEntry(at, e.name, e.number, e.type, e.size, count, e.bytes.byteLength, 0);
      file.set(e.bytes, at + 20);
    } else {
      writeEntry(at, e.name, e.number, e.type, e.size, count, e.bytes.byteLength, offset);
      file.set(e.bytes, offset);
    }
  });

  return file;
}

/* ------------------------------------------------------------------ *
 * Reading files
 * ------------------------------------------------------------------ */

describe('reading trace files', () => {
  const seq = randomSeq(60, 3);
  const quality = seq.split('').map((_, i) => (i < 10 ? 8 : 48));

  it('recognises an ABI chromatogram', () => {
    expect(isAb1(makeAb1(seq, quality))).toBe(true);
    expect(isAb1(Uint8Array.from([62, 65, 66, 67]))).toBe(false);
  });

  it('reads base calls, qualities, peaks and the sample name', () => {
    const parsed = parseAb1(makeAb1(seq, quality), 'file.ab1');
    expect(parsed.seq).toBe(seq);
    expect(parsed.quality).toEqual(quality);
    expect(parsed.name).toBe('sample A');
    expect(parsed.peaks?.length).toBe(seq.length);
    expect(parsed.source).toBe('ab1');
  });

  it('puts each dye trace under the right base', () => {
    const parsed = parseAb1(makeAb1(seq, quality));
    const traces = parsed.traces;
    expect(traces).toBeDefined();
    if (!traces) return;
    // The middle sample of each base's triplet is tall in that base's channel.
    for (let i = 0; i < 10; i++) {
      const base = seq[i] as 'A' | 'C' | 'G' | 'T';
      expect(traces[base][i * 3 + 1]).toBe(1000);
    }
  });

  it('falls back to the given name when the file carries no sample name', () => {
    const parsed = parseAb1(makeAb1(seq, quality, ''), 'plate-A01.ab1');
    expect(parsed.name).toBe('plate-A01.ab1');
  });

  it('reads a FASTA read', () => {
    const parsed = parseTextRead('>colony 4\nACGTACGT\nAACCGGTT\n', 'x');
    expect(parsed.name).toBe('colony 4');
    expect(parsed.seq).toBe('ACGTACGTAACCGGTT');
    expect(parsed.quality).toEqual([]);
  });

  it('reads a file that is nothing but bases', () => {
    const parsed = parseTextRead('acgt acgt\n1 acgt\n', 'raw.seq');
    expect(parsed.seq).toBe('ACGTACGTACGT');
    expect(parsed.name).toBe('raw.seq');
  });

  it('chooses the format from the bytes', () => {
    expect(parseRead(makeAb1(seq, quality)).source).toBe('ab1');
    expect(parseRead(Uint8Array.from('>a\nACGTACGT', (c) => c.charCodeAt(0))).source).toBe('text');
  });

  it('refuses a file with no bases in it', () => {
    expect(() => parseTextRead('>empty\n\n')).toThrow(/no bases/i);
  });
});

/* ------------------------------------------------------------------ *
 * Trimming
 * ------------------------------------------------------------------ */

describe('trimming', () => {
  it('keeps a read with no quality scores whole', () => {
    const r = read(randomSeq(200, 11));
    expect(trimRead(r)).toEqual({ start: 0, end: 200, empty: false });
  });

  it('cuts the noisy ends off', () => {
    const seq = randomSeq(200, 12);
    const quality = seq.split('').map((_, i) => (i < 30 || i >= 170 ? 6 : 50));
    const trimmed = trimRead(read(seq, quality), 20, 20);
    expect(trimmed.start).toBe(30);
    expect(trimmed.end).toBe(170);
  });

  it('reports a read that is poor all the way through', () => {
    const seq = randomSeq(100, 13);
    const trimmed = trimRead(read(seq, seq.split('').map(() => 5)));
    expect(trimmed.empty).toBe(true);
  });
});

/* ------------------------------------------------------------------ *
 * Alignment
 * ------------------------------------------------------------------ */

describe('aligning a read to a plasmid', () => {
  const template = randomSeq(3000, 21);
  const doc = plasmid(template);

  it('places a clean forward read exactly', () => {
    const a = alignRead(doc, read(template.slice(500, 1100)));
    expect(a).toBeDefined();
    if (!a) return;
    expect(a.strand).toBe(1);
    expect(a.start).toBe(500);
    expect(a.end).toBe(1100);
    expect(a.differences).toEqual([]);
    expect(a.identity).toBe(1);
  });

  it('places a reverse read and says which strand it is', () => {
    const a = alignRead(doc, read(reverseComplement(template.slice(800, 1400))));
    expect(a).toBeDefined();
    if (!a) return;
    expect(a.strand).toBe(-1);
    expect(a.start).toBe(800);
    expect(a.end).toBe(1400);
    expect(a.differences).toEqual([]);
  });

  it('finds a single-base change and gives its position on the plasmid', () => {
    const slice = template.slice(500, 1100).split('');
    const at = 300;
    const was = slice[at] as string;
    slice[at] = was === 'A' ? 'G' : 'A';
    const a = alignRead(doc, read(slice.join('')));
    expect(a).toBeDefined();
    if (!a) return;
    expect(a.differences).toHaveLength(1);
    const d = a.differences[0];
    expect(d?.kind).toBe('mismatch');
    expect(d?.position).toBe(500 + at);
    expect(d?.templateBase).toBe(was);
    expect(d?.readBase).toBe(slice[at]);
  });

  it('reports the read position of a change on the lower strand', () => {
    const slice = template.slice(800, 1400).split('');
    const at = 200;
    slice[at] = slice[at] === 'C' ? 'T' : 'C';
    const a = alignRead(doc, read(reverseComplement(slice.join(''))));
    expect(a).toBeDefined();
    if (!a) return;
    expect(a.differences).toHaveLength(1);
    const d = a.differences[0];
    expect(d?.position).toBe(800 + at);
    // Counting from the other end of the read, since it was traced backwards.
    expect(d?.readIndex).toBe(600 - 1 - at);
  });

  it('finds a deletion in the read', () => {
    const slice = template.slice(500, 1100);
    const withGap = slice.slice(0, 300) + slice.slice(303);
    const a = alignRead(doc, read(withGap));
    expect(a).toBeDefined();
    if (!a) return;
    const deletions = a.differences.filter((d) => d.kind === 'deletion');
    expect(deletions).toHaveLength(3);
    expect(deletions[0]?.position).toBe(800);
  });

  it('finds extra bases in the read', () => {
    const slice = template.slice(500, 1100);
    const withInsert = `${slice.slice(0, 300)}AAAA${slice.slice(300)}`;
    const a = alignRead(doc, read(withInsert));
    expect(a).toBeDefined();
    if (!a) return;
    const insertions = a.differences.filter((d) => d.kind === 'insertion');
    expect(insertions).toHaveLength(4);
    expect(insertions.every((d) => d.readBase === 'A')).toBe(true);
  });

  it('marks a disagreement from a weak base call as doubtful', () => {
    const slice = template.slice(500, 1100).split('');
    slice[300] = slice[300] === 'A' ? 'G' : 'A';
    const quality = slice.map((_, i) => (i === 300 ? 9 : 55));
    const a = alignRead(doc, read(slice.join(''), quality));
    expect(a).toBeDefined();
    if (!a) return;
    expect(a.differences[0]?.lowQuality).toBe(true);
    expect(describeAlignment(a)).toMatch(/doubtful/);
  });

  it('trims the noisy ends before aligning', () => {
    const core = template.slice(500, 1100);
    const noisy = `${randomSeq(40, 77)}${core}${randomSeq(40, 78)}`;
    const quality = noisy.split('').map((_, i) => (i < 40 || i >= 640 ? 5 : 55));
    const a = alignRead(doc, read(noisy, quality));
    expect(a).toBeDefined();
    if (!a) return;
    expect(a.differences).toEqual([]);
    expect(a.readStart).toBe(40);
  });

  it('aligns a read that runs over the origin of a circular plasmid', () => {
    const over = template.slice(2800) + template.slice(0, 300);
    const a = alignRead(doc, read(over));
    expect(a).toBeDefined();
    if (!a) return;
    expect(a.wraps).toBe(true);
    expect(a.start).toBe(2800);
    expect(a.end).toBe(3300);
    expect(a.differences).toEqual([]);
  });

  it('does not wrap a linear sequence round', () => {
    const linear = plasmid(template, 'linear');
    const over = template.slice(2800) + template.slice(0, 300);
    const a = alignRead(linear, read(over));
    expect(a).toBeDefined();
    if (!a) return;
    expect(a.wraps).toBe(false);
    expect(a.end).toBeLessThanOrEqual(3000);
  });

  it('refuses a read from a different construct', () => {
    expect(alignRead(doc, read(randomSeq(600, 999)))).toBeUndefined();
  });

  it('refuses a read that is poor all the way through', () => {
    const slice = template.slice(500, 1100);
    expect(alignRead(doc, read(slice, slice.split('').map(() => 4)))).toBeUndefined();
  });

  it('describes an alignment in a sentence', () => {
    const a = alignRead(doc, read(template.slice(500, 1100)));
    expect(a).toBeDefined();
    if (!a) return;
    expect(describeAlignment(a)).toBe('top strand, 501\u20131100, 100.0% identical, no differences');
  });
});

/* ------------------------------------------------------------------ *
 * Coverage
 * ------------------------------------------------------------------ */

describe('coverage', () => {
  const template = randomSeq(2000, 31);
  const doc = plasmid(template);

  it('adds up what the reads account for and what they miss', () => {
    const reads = [
      read(template.slice(0, 600)),
      read(reverseComplement(template.slice(400, 1000))),
      read(template.slice(1200, 1800)),
    ].map((r, i) => ({ ...r, id: `r${i}` }));
    const alignments = reads.map((r) => alignRead(doc, r)).filter((a): a is NonNullable<typeof a> => !!a);
    expect(alignments).toHaveLength(3);
    const c = coverageOf(doc, alignments);
    expect(c.covered).toBe(1600);
    expect(c.bothStrands).toBe(200);
    expect(c.fraction).toBeCloseTo(0.8, 5);
    expect(c.gaps).toEqual([
      { start: 1000, end: 1200 },
      { start: 1800, end: 2000 },
    ]);
  });

  it('counts nothing when there are no reads', () => {
    expect(coverageOf(doc, []).covered).toBe(0);
    expect(coverageOf(doc, []).gaps).toEqual([{ start: 0, end: 2000 }]);
  });
});
