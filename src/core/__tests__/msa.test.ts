import { describe, expect, it } from 'vitest';
import {
  GAP,
  NOT_COVERED,
  alignReadsToTemplate,
  consensusOf,
  disagreements,
  guideOrder,
  kmerDistance,
  progressiveMsa,
} from '../msa';
import type { SangerRead } from '../sanger';
import { reverseComplement } from '../sequence';
import type { DnaSequence } from '../types';

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function randomSeq(length: number, seed = 5): string {
  const random = mulberry32(seed);
  let out = '';
  for (let i = 0; i < length; i++) out += 'ACGT'[Math.floor(random() * 4)];
  return out;
}

function doc(seq: string, name = 'pTest'): DnaSequence {
  return { id: 'ref', name, seq, topology: 'circular', features: [], primers: [], history: [] };
}

function read(name: string, seq: string): SangerRead {
  return { id: name, name, seq, quality: [], source: 'text' };
}

describe('reads laid against a reference', () => {
  const template = randomSeq(1200, 19);
  const reference = doc(template);

  it('puts every row in the same columns as the reference', () => {
    const alignment = alignReadsToTemplate(reference, [
      read('read A', template.slice(100, 500)),
      read('read B', reverseComplement(template.slice(400, 800))),
    ]);
    expect(alignment.rows).toHaveLength(3);
    expect(alignment.columns).toBe(template.length);
    for (const row of alignment.rows) expect(row.aligned).toHaveLength(alignment.columns);
    expect(alignment.rows[0]?.aligned).toBe(template);
  });

  it('leaves the part a read does not cover blank, not gapped', () => {
    const alignment = alignReadsToTemplate(reference, [read('read A', template.slice(100, 500))]);
    const row = alignment.rows[1];
    expect(row).toBeDefined();
    if (!row) return;
    expect(row.aligned[50]).toBe(NOT_COVERED);
    expect(row.aligned[200]).toBe(template[200]);
    expect(row.from).toBe(100);
    expect(row.to).toBe(499);
    expect(row.identity).toBe(1);
  });

  it('says which strand each read came from', () => {
    const alignment = alignReadsToTemplate(reference, [
      read('forward', template.slice(100, 500)),
      read('reverse', reverseComplement(template.slice(100, 500))),
    ]);
    expect(alignment.rows[1]?.strand).toBe(1);
    expect(alignment.rows[2]?.strand).toBe(-1);
  });

  it('shows a changed base in the read against the reference', () => {
    const slice = template.slice(100, 500).split('');
    slice[200] = slice[200] === 'A' ? 'G' : 'A';
    const alignment = alignReadsToTemplate(reference, [read('mutant', slice.join(''))]);
    const row = alignment.rows[1];
    expect(row?.aligned[300]).toBe(slice[200]);
    expect(row?.aligned[300]).not.toBe(template[300]);
    expect(disagreements(alignment)).toEqual([300]);
  });

  it('opens columns for bases the reference does not have, and gaps the others', () => {
    const slice = template.slice(100, 500);
    const withInsert = `${slice.slice(0, 200)}TTT${slice.slice(200)}`;
    const alignment = alignReadsToTemplate(reference, [
      read('insert', withInsert),
      read('plain', slice),
    ]);
    // Three columns more than the template, and the reference is gapped there.
    expect(alignment.columns).toBe(template.length + 3);
    const inserted = alignment.positions.map((p, i) => (p === null ? i : -1)).filter((i) => i >= 0);
    expect(inserted).toHaveLength(3);
    for (const column of inserted) {
      expect(alignment.rows[0]?.aligned[column]).toBe(GAP);
      expect(alignment.rows[1]?.aligned[column]).toBe('T');
      // The read without the insertion has no bases to put there.
      expect(alignment.rows[2]?.aligned[column]).toBe(NOT_COVERED);
    }
  });

  it('keeps the template position of every column, for the ruler', () => {
    const alignment = alignReadsToTemplate(reference, [read('read A', template.slice(100, 500))]);
    expect(alignment.positions[0]).toBe(0);
    expect(alignment.positions[999]).toBe(999);
  });

  it('says which reads do not belong to this construct', () => {
    const alignment = alignReadsToTemplate(reference, [read('wrong', randomSeq(400, 777))]);
    expect(alignment.rows).toHaveLength(1);
    expect(alignment.problems.join(' ')).toMatch(/wrong does not match pTest/);
  });

  it('carries a timestamp, and the sequencing run date when given', () => {
    const made = alignReadsToTemplate(reference, [read('read A', template.slice(100, 500))], {
      name: 'Plate 3',
      runAt: '2026-12-18',
    });
    expect(made.name).toBe('Plate 3');
    expect(made.runAt).toBe('2026-12-18');
    expect(Date.parse(made.createdAt)).toBeGreaterThan(0);
    expect(made.method).toBe('template');
  });
});

describe('progressive alignment', () => {
  it('counts shared words as nearness', () => {
    const a = randomSeq(300, 61);
    expect(kmerDistance(a, a)).toBe(0);
    expect(kmerDistance(a, randomSeq(300, 62))).toBeGreaterThan(0.9);
  });

  it('joins the closest pair first', () => {
    const a = randomSeq(300, 63);
    const near = `${a.slice(0, 150)}TTTT${a.slice(154)}`;
    const far = randomSeq(300, 64);
    const order = guideOrder([a, far, near]);
    // The first join is the two that are nearly the same, indexes 0 and 2.
    expect(order[0]).toEqual([0, 2]);
  });

  it('aligns three sequences into one set of columns', () => {
    const base = randomSeq(200, 65);
    const one = base;
    const two = `${base.slice(0, 100)}${base.slice(105)}`; // five bases missing
    const three = `${base.slice(0, 50)}GGGG${base.slice(50)}`; // four extra
    const alignment = progressiveMsa([
      { id: '1', name: 'one', seq: one },
      { id: '2', name: 'two', seq: two },
      { id: '3', name: 'three', seq: three },
    ]);
    expect(alignment.rows).toHaveLength(3);
    const lengths = new Set(alignment.rows.map((r) => r.aligned.length));
    expect(lengths.size).toBe(1);
    expect(alignment.columns).toBe(alignment.rows[0]?.aligned.length);
    // Taking the gaps out gives back what went in.
    for (const [i, row] of alignment.rows.entries()) {
      const original = [one, two, three].find((s) => s === row.aligned.replace(/-/g, ''));
      expect(original, `row ${i} survives the alignment`).toBeDefined();
    }
  });

  it('puts the gaps where the missing bases are', () => {
    const base = randomSeq(120, 66);
    const short = `${base.slice(0, 60)}${base.slice(66)}`;
    const alignment = progressiveMsa([
      { id: '1', name: 'full', seq: base },
      { id: '2', name: 'short', seq: short },
    ]);
    const row = alignment.rows.find((r) => r.name === 'short');
    expect(row?.aligned.match(/-/g)).toHaveLength(6);
    expect(row?.identity).toBeGreaterThan(0.9);
  });

  it('refuses a sequence too long to align this way, and says so', () => {
    const alignment = progressiveMsa(
      [
        { id: '1', name: 'big', seq: randomSeq(300, 67) },
        { id: '2', name: 'small', seq: randomSeq(100, 68) },
      ],
      { maxLength: 200 },
    );
    expect(alignment.problems.join(' ')).toMatch(/big is 300 bases, longer than the 200/);
  });

  it('needs at least two sequences', () => {
    const alignment = progressiveMsa([{ id: '1', name: 'alone', seq: 'ACGTACGT' }]);
    expect(alignment.rows).toEqual([]);
    expect(alignment.problems.join(' ')).toMatch(/at least two sequences/);
  });
});

describe('consensus', () => {
  it('takes the commonest base in each column, ignoring what is not covered', () => {
    const template = randomSeq(400, 71);
    const reference = doc(template);
    const changed = template.slice(50, 350).split('');
    changed[100] = changed[100] === 'A' ? 'C' : 'A';
    const alignment = alignReadsToTemplate(reference, [
      read('one', template.slice(50, 350)),
      read('two', changed.join('')),
    ]);
    const consensus = consensusOf(alignment);
    expect(consensus).toHaveLength(alignment.columns);
    // Two rows agree with the reference at the changed column, one does not.
    expect(consensus[150]).toBe(template[150]);
  });
});
