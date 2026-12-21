import { describe, expect, it } from 'vitest';
import { designPrimerPair, findBindings, makePrimer, meltingTemp } from '../primers';
import { emptySequence, reverseComplement } from '../sequence';
import type { DnaSequence } from '../types';

/**
 * Reference values come from Biopython's MeltingTemp.Tm_NN with the
 * Allawi & SantaLucia (1997) table and the Owczarzy (2004) salt correction,
 * at 125 nM effective duplex concentration and 50 mM monovalent salt.
 */
describe('meltingTemp', () => {
  const cases: Array<[string, number]> = [
    ['GTAAAACGACGGCCAGT', 52.49],
    ['ATGCATGCATGCATGCATGC', 57.89],
    ['GCGCGCGCGCGCGCGCGCGC', 84.42],
    ['ATATATATATATATATATAT', 23.34],
    ['CAGGAAACAGCTATGAC', 46.52],
  ];

  for (const [seq, expected] of cases) {
    it(`matches the reference value for ${seq}`, () => {
      expect(meltingTemp(seq)).toBeCloseTo(expected, 2);
    });
  }

  it('rises with salt concentration', () => {
    expect(meltingTemp('ATGCATGCATGCATGCATGC', { saltMM: 200 }))
      .toBeGreaterThan(meltingTemp('ATGCATGCATGCATGCATGC', { saltMM: 50 }));
  });

  it('returns zero for a sequence too short to have nearest neighbours', () => {
    expect(meltingTemp('A')).toBe(0);
  });
});

const template: DnaSequence = {
  id: 's',
  name: 'template',
  seq: 'AAAAGGTACCATGGCTAGCTAGGGCCCTTTT',
  topology: 'linear',
  features: [],
  primers: [],
  history: [],
};

describe('findBindings', () => {
  it('finds a forward primer', () => {
    const p = makePrimer('fwd', 'GGTACCATGGCTAGC');
    const hits = findBindings(template, [p]);
    expect(hits).toHaveLength(1);
    expect(hits[0]).toMatchObject({ start: 4, strand: 1, matchLength: 15 });
  });

  it('finds a reverse primer', () => {
    const p = makePrimer('rev', 'AAAAGGGCCCTAGCTAGCCATG');
    const hits = findBindings(template, [p]);
    expect(hits[0]?.strand).toBe(-1);
  });

  it('ignores a non-annealing 5 prime tail', () => {
    // The first 10 bases are an added restriction site that is not in the template.
    const p = makePrimer('tailed', 'CCCCCCCCCCGGTACCATGGCTAGC');
    const hits = findBindings(template, [p]);
    expect(hits).toHaveLength(1);
    expect(hits[0]?.matchLength).toBe(15);
  });

  it('reports nothing when the primer does not match', () => {
    expect(findBindings(template, [makePrimer('no', 'TTTTTTTTTTTTTTTT')])).toHaveLength(0);
  });
});

describe('designPrimerPair', () => {
  const doc: DnaSequence = {
    ...emptySequence('pTest'),
    id: 'seq_test',
    topology: 'circular',
    // A 400 bp stretch with mixed, non-repetitive composition.
    seq: makeSequence(400),
  };

  it('amplifies exactly the chosen region', () => {
    const pair = designPrimerPair(doc, 50, 250);
    expect(pair).not.toBeNull();
    expect(pair!.productStart).toBe(50);
    expect(pair!.productEnd).toBe(250);
    expect(pair!.productLength).toBe(200);
    expect(pair!.forward.start).toBe(50);
    expect(pair!.reverse.end).toBe(250);
  });

  it('puts the primers on the template they came from', () => {
    const pair = designPrimerPair(doc, 50, 250)!;
    expect(doc.seq.slice(pair.forward.start, pair.forward.start + pair.forward.length)).toBe(pair.forward.sequence);
    const tail = doc.seq.slice(pair.reverse.end - pair.reverse.length, pair.reverse.end);
    expect(reverseComplement(tail)).toBe(pair.reverse.sequence);
  });

  it('matches the two melting temperatures to each other', () => {
    const pair = designPrimerPair(doc, 50, 250, { targetTm: 62 })!;
    expect(Math.abs(pair.forward.tm - pair.reverse.tm)).toBeLessThan(3);
  });

  it('follows the melting temperature it is asked for', () => {
    const low = designPrimerPair(doc, 50, 250, { targetTm: 52 })!;
    const high = designPrimerPair(doc, 50, 250, { targetTm: 68 })!;
    expect(low.forward.tm).toBeLessThan(high.forward.tm);
    expect(low.forward.length).toBeLessThan(high.forward.length);
  });

  it('says so when the ends of the region cannot reach the target', () => {
    const pair = designPrimerPair(doc, 50, 250, { targetTm: 75 })!;
    expect(pair.warnings.join(' ')).toMatch(/below the 75 °C asked for/);
  });

  it('keeps the primers inside the length range', () => {
    const pair = designPrimerPair(doc, 50, 250, { minLength: 20, maxLength: 24 })!;
    for (const p of [pair.forward, pair.reverse]) {
      expect(p.length).toBeGreaterThanOrEqual(20);
      expect(p.length).toBeLessThanOrEqual(24);
    }
  });

  it('designs across the origin of a circular sequence', () => {
    const pair = designPrimerPair(doc, 380, 480);
    expect(pair).not.toBeNull();
    expect(pair!.forward.start).toBe(380);
    expect(pair!.reverse.end).toBe(80);
  });

  it('refuses a region too short to hold two primers', () => {
    expect(designPrimerPair(doc, 10, 30)).toBeNull();
  });

  it('finds the primers it designed back on the template', () => {
    const pair = designPrimerPair(doc, 50, 250)!;
    const primers = [makePrimer('F', pair.forward.sequence), makePrimer('R', pair.reverse.sequence)];
    const bindings = findBindings(doc, primers);
    expect(bindings.some((b) => b.strand === 1 && b.start === 50)).toBe(true);
    expect(bindings.some((b) => b.strand === -1 && b.end === 250)).toBe(true);
  });
});

/** A deterministic, non-repetitive test sequence of roughly even base composition. */
function makeSequence(n: number): string {
  const bases = 'ACGT';
  let seed = 12345;
  let out = '';
  for (let i = 0; i < n; i++) {
    // Mulberry32: the low bits of a plain linear congruential generator are
    // nearly constant, which would give a run of one base.
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    out += bases[((t ^ (t >>> 14)) >>> 0) % 4];
  }
  return out;
}

describe('findBindings with a 5′ tail', () => {
  // A 20-base stretch to anneal to, with room on both sides.
  const anneal = 'GCTAGCATCGGATCCATTGC';
  const left = 'TTTTTTTTTTAAAAAAAAAA';
  const right = 'CCCCCCCCCCGGGGGGGGGG';
  const template: DnaSequence = {
    ...emptySequence('pTail'),
    id: 'seq_tail',
    seq: left + anneal + right,
    topology: 'linear',
  };

  it('reports no mismatch for a primer that matches throughout', () => {
    const b = findBindings(template, [makePrimer('exact', anneal)]);
    expect(b).toHaveLength(1);
    expect(b[0]).toMatchObject({ start: left.length, matchLength: 20, mismatches: 0, overhang: 0, tail: '' });
  });

  it('counts the bases of a deliberate tail that differ from the template', () => {
    // A restriction site added on the 5′ end, over template bases that differ.
    const primer = makePrimer('tailed', 'GAATTC' + anneal);
    const b = findBindings(template, [primer]);
    expect(b).toHaveLength(1);
    expect(b[0]!.matchLength).toBe(20);
    expect(b[0]!.tail).toBe('GAATTC');
    // The six template bases upstream are AAAAAA, so only the two As of GAATTC match.
    expect(b[0]!.mismatches).toBe(4);
    expect(b[0]!.overhang).toBe(0);
  });

  it('treats a tail that matches the template as part of the match', () => {
    const primer = makePrimer('extended', left.slice(-6) + anneal);
    // Nothing is a tail if it anneals, so the match simply runs six bases longer.
    expect(findBindings(template, [primer])[0]).toMatchObject({
      start: left.length - 6,
      matchLength: 26,
      tail: '',
      mismatches: 0,
    });
  });

  it('calls bases hanging off a linear end an overhang, not a mismatch', () => {
    const primer = makePrimer('hanging', 'GGGG' + left.slice(0, 6) + anneal);
    const b = findBindings({ ...template, seq: left.slice(0, 6) + anneal + right }, [primer]);
    expect(b).toHaveLength(1);
    expect(b[0]).toMatchObject({ overhang: 4, mismatches: 0 });
  });

  it('compares the tail against the other strand for a reverse primer', () => {
    const primer = makePrimer('tailed reverse', 'GAATTC' + reverseComplement(anneal));
    const b = findBindings(template, [primer]);
    expect(b).toHaveLength(1);
    expect(b[0]!.strand).toBe(-1);
    expect(b[0]!.start).toBe(left.length);
    // The template downstream is CCCCCC, so the primer's tail lies over GGGGGG.
    expect(b[0]!.tail).toBe('GAATTC');
    expect(b[0]!.mismatches).toBe(5);
    expect(b[0]!.overhang).toBe(0);
  });

  it('matches across the origin of a circular template', () => {
    const circular: DnaSequence = { ...template, seq: anneal + right + left, topology: 'circular' };
    const primer = makePrimer('wrapping', left.slice(-6) + anneal);
    const b = findBindings(circular, [primer]);
    expect(b).toHaveLength(1);
    // The match begins six bases before the origin and ends after it.
    expect(b[0]).toMatchObject({ start: circular.seq.length - 6, end: 20, matchLength: 26, mismatches: 0 });
  });

  it('compares a mismatched tail across the origin too', () => {
    const circular: DnaSequence = { ...template, seq: anneal + right + left, topology: 'circular' };
    const b = findBindings(circular, [makePrimer('tailed', 'GAATTC' + anneal)]);
    expect(b).toHaveLength(1);
    // Before the origin the template reads AAAAAA, as on the linear version.
    expect(b[0]).toMatchObject({ start: 0, tail: 'GAATTC', mismatches: 4, overhang: 0 });
  });
});

describe('where a primer does not match', () => {
  it('names the template positions the 5\u2019 tail covers but differs from', () => {
    const template = 'TTTACACTTTATGCTTCCGGCTCGTATGTTGTGTGGAATTGTGAGCGGATAACAATTTCACACAGGA';
    const doc: DnaSequence = {
      id: 'd', name: 'd', seq: `AAAAAAAAAA${template}`, topology: 'linear',
      features: [], primers: [makePrimer('tailed', `GAATTC${template.slice(0, 24)}`)], history: [],
    };
    const binding = findBindings(doc, doc.primers)[0];
    expect(binding).toBeDefined();
    if (!binding) return;
    expect(binding.start).toBe(10);
    expect(binding.mismatches).toBe(binding.mismatchPositions.length);
    // The tail lies over the ten A's in front of the template.
    expect(binding.tailStart).toBe(4);
    expect(binding.tailEnd).toBe(10);
    for (const position of binding.mismatchPositions) {
      expect(position).toBeGreaterThanOrEqual(binding.tailStart);
      expect(position).toBeLessThan(binding.tailEnd);
      // Every reported position really does differ from the primer.
      expect(doc.seq[position]).toBe('A');
    }
    // GAATTC against AAAAAA differs at G, T, T and C.
    expect(binding.mismatchPositions).toEqual([4, 7, 8, 9]);
  });

  it('reports no mismatched positions for a primer that matches exactly', () => {
    const doc: DnaSequence = {
      id: 'd', name: 'd', seq: 'TTTACACTTTATGCTTCCGGCTCGTATGTTGTGTGGAATTGTGAGCGG', topology: 'linear',
      features: [], primers: [makePrimer('clean', 'TTTACACTTTATGCTTCCGGCTCG')], history: [],
    };
    const binding = findBindings(doc, doc.primers)[0];
    expect(binding?.mismatchPositions).toEqual([]);
    expect(binding?.tailStart).toBe(binding?.tailEnd);
  });
});
