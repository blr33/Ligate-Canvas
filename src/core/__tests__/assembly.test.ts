import { describe, expect, it } from 'vitest';
import {
  type AssemblyPrimerPair,
  TYPE_IIS,
  assemblyPrimers,
  planGibson,
  planGoldenGate,
  sharedEnd,
} from '../assembly';
import { enzymeByName } from '../enzymes';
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

function randomSeq(length: number, seed = 3): string {
  const random = mulberry32(seed);
  let out = '';
  for (let i = 0; i < length; i++) out += 'ACGT'[Math.floor(random() * 4)];
  return out;
}

function piece(name: string, seq: string, topology: 'linear' | 'circular' = 'linear'): DnaSequence {
  return { id: name, name, seq, topology, features: [], primers: [], history: [] };
}

/* ------------------------------------------------------------------ *
 * Gibson
 * ------------------------------------------------------------------ */

describe('Gibson assembly', () => {
  // Three fragments cut out of one circle, each sharing 25 bases with the next.
  const circle = randomSeq(900, 61);
  const overlap = 25;
  const take = (from: number, to: number): string =>
    to <= circle.length ? circle.slice(from, to) : circle.slice(from) + circle.slice(0, to - circle.length);
  const a = piece('A', take(0, 300 + overlap));
  const b = piece('B', take(300, 600 + overlap));
  const c = piece('C', take(600, 900 + overlap));

  it('finds the longest shared end', () => {
    expect(sharedEnd('AAACCCGGG', 'GGGTTT', 3, 10)).toBe('GGG');
    expect(sharedEnd('AAACCCGGG', 'TTTGGG', 3, 10)).toBe('');
    expect(sharedEnd('ACGTACGT', 'ACGTACGT', 2, 4)).toBe('ACGT');
  });

  it('puts three fragments in order and closes the circle', () => {
    const plan = planGibson([a, c, b]);
    expect(plan.ok).toBe(true);
    expect(plan.circular).toBe(true);
    expect(plan.order.map((p) => p.name)).toEqual(['A', 'B', 'C']);
    expect(plan.overlaps.every((o) => o.length === overlap)).toBe(true);
    expect(plan.product?.seq).toBe(circle);
    expect(plan.product?.topology).toBe('circular');
  });

  it('turns a fragment round when it was given the other way about', () => {
    const flipped = piece('B', reverseComplement(b.seq));
    const plan = planGibson([a, flipped, c]);
    expect(plan.ok).toBe(true);
    expect(plan.order.find((p) => p.name === 'B')?.flipped).toBe(true);
    expect(plan.product?.seq).toBe(circle);
  });

  it('carries features across, at their new positions', () => {
    const withFeature: DnaSequence = {
      ...b,
      features: [{ id: 'f1', name: 'gene', type: 'CDS', start: 10, end: 100, strand: 1 }],
    };
    const plan = planGibson([a, withFeature, c]);
    const moved = plan.product?.features.find((f) => f.name === 'gene');
    expect(moved).toBeDefined();
    expect(moved?.start).toBe(300 + 10);
    expect(moved?.end).toBe(300 + 100);
  });

  it('says when the ends are too short to join', () => {
    const short = piece('D', `${take(300 - 5, 300)}${randomSeq(200, 71)}`);
    const plan = planGibson([a, short]);
    expect(plan.ok).toBe(false);
    expect(plan.problems.join(' ')).toMatch(/at least 20 bp/);
  });

  it('refuses a circular fragment and says what to do', () => {
    const plan = planGibson([piece('vector', circle, 'circular'), b]);
    expect(plan.ok).toBe(false);
    expect(plan.problems.join(' ')).toMatch(/Cut it or amplify it first/);
  });

  it('reports a linear product when the last end does not meet the first', () => {
    const open = piece('C', take(600, 880));
    const plan = planGibson([a, b, open]);
    expect(plan.ok).toBe(true);
    expect(plan.circular).toBe(false);
    expect(plan.product?.topology).toBe('linear');
    expect(plan.problems.join(' ')).toMatch(/stays linear/);
  });
});

/* ------------------------------------------------------------------ *
 * Assembly primers
 * ------------------------------------------------------------------ */

describe('assembly primers', () => {
  const one = piece('insert', randomSeq(400, 81));
  const two = piece('backbone', randomSeq(600, 83));

  it('gives each fragment a tail copied from the fragment before it', () => {
    const pairs = assemblyPrimers([one, two]);
    expect(pairs).toHaveLength(2);
    const first = pairs[0] as AssemblyPrimerPair;
    // Circular by default, so the first fragment follows the last.
    expect(first.forward.tail).toBe(two.seq.slice(two.seq.length - 20));
    expect(first.forward.sequence).toBe(first.forward.tail + first.forward.anneal);
    expect(one.seq.startsWith(first.forward.anneal)).toBe(true);
  });

  it('points the reverse primer the other way, with the next fragment on its tail', () => {
    const pairs = assemblyPrimers([one, two]);
    const first = pairs[0] as AssemblyPrimerPair;
    // The tail comes first, at the 5' end, as it does on the forward primer.
    expect(first.reverse.sequence).toBe(first.reverse.tail + first.reverse.anneal);
    expect(first.reverse.tail).toBe(reverseComplement(two.seq.slice(0, 20)));
    expect(one.seq.endsWith(reverseComplement(first.reverse.anneal))).toBe(true);
  });

  it('chooses an annealing length near the target melting temperature', () => {
    for (const pair of assemblyPrimers([one, two], { targetTm: 62 })) {
      expect(pair.forward.tm).toBeGreaterThan(55);
      expect(pair.forward.tm).toBeLessThan(70);
      expect(pair.forward.anneal.length).toBeGreaterThanOrEqual(18);
      expect(pair.forward.anneal.length).toBeLessThanOrEqual(30);
    }
  });

  it('leaves the outer ends bare for a linear assembly', () => {
    const pairs = assemblyPrimers([one, two], { circular: false });
    expect((pairs[0] as AssemblyPrimerPair).forward.tail).toBe('');
    expect((pairs[1] as AssemblyPrimerPair).reverse.tail).toBe('');
  });

  it('makes products that really do overlap, so Gibson can join them', () => {
    const pairs = assemblyPrimers([one, two]);
    // The product of each fragment is its tail, the fragment, and the next tail.
    const products = [one, two].map((fragment, i) => {
      const pair = pairs[i] as AssemblyPrimerPair;
      return piece(fragment.name, pair.forward.tail + fragment.seq + reverseComplement(pair.reverse.tail));
    });
    const plan = planGibson(products);
    expect(plan.ok).toBe(true);
    expect(plan.circular).toBe(true);
  });
});

/* ------------------------------------------------------------------ *
 * Golden Gate
 * ------------------------------------------------------------------ */

describe('Golden Gate assembly', () => {
  const BsaI = enzymeByName('BsaI');

  /**
   * A piece flanked by BsaI sites pointing inwards, so that the digest
   * releases the middle with the overhangs `left` and `right`.
   */
  /** A body with no site for the enzyme in it, which Golden Gate requires. */
  function body(length: number, seed: number): string {
    for (let attempt = 0; attempt < 50; attempt++) {
      const candidate = randomSeq(length, seed + attempt * 1000);
      if (!/GGTCTC|GAGACC/.test(candidate)) return candidate;
    }
    throw new Error('no clean body found');
  }

  function cassette(name: string, left: string, body: string, right: string): DnaSequence {
    const forward = `GGTCTCA${left}${body}${right}`;
    const closing = reverseComplement('GGTCTCA');
    return piece(name, `TTTT${forward}${closing}TTTT`);
  }

  it('lists the Type IIS enzymes it knows', () => {
    expect(TYPE_IIS.map((e) => e.name)).toContain('BsaI');
    expect(TYPE_IIS.map((e) => e.name)).toContain('BsmBI');
    for (const enzyme of TYPE_IIS) expect(enzyme.ovhg).toBeLessThan(0);
  });

  it('joins three cassettes into a circle in overhang order', () => {
    if (!BsaI) throw new Error('BsaI missing');
    const one = cassette('promoter', 'AATG', body(120, 91), 'GCTT');
    const two = cassette('gene', 'GCTT', body(200, 92), 'CGCT');
    const three = cassette('backbone', 'CGCT', body(300, 93), 'AATG');
    const plan = planGoldenGate([one, three, two], BsaI);
    expect(plan.problems).toEqual([]);
    expect(plan.ok).toBe(true);
    expect(plan.circular).toBe(true);
    expect(plan.order.map((p) => p.fragmentName)).toEqual(['promoter', 'gene', 'backbone']);
    expect(plan.order.map((p) => p.leftOverhang)).toEqual(['AATG', 'GCTT', 'CGCT']);
    // 120 + 200 + 300 bases of body, plus the four bases of each overhang.
    expect(plan.product?.seq).toHaveLength(120 + 200 + 300 + 12);
    expect(plan.product?.topology).toBe('circular');
  });

  it('says which fragment has no site for the enzyme', () => {
    if (!BsaI) throw new Error('BsaI missing');
    const one = cassette('promoter', 'AATG', body(120, 94), 'GCTT');
    const plain = piece('plain', body(300, 95));
    const plan = planGoldenGate([one, plain], BsaI);
    expect(plan.ok).toBe(false);
    expect(plan.problems.join(' ')).toMatch(/plain has no BsaI site/);
  });

  it('says when two pieces could follow the same one', () => {
    if (!BsaI) throw new Error('BsaI missing');
    const one = cassette('promoter', 'AATG', body(120, 96), 'GCTT');
    const two = cassette('gene A', 'GCTT', body(200, 97), 'CGCT');
    const three = cassette('gene B', 'GCTT', body(200, 98), 'CGCT');
    const four = cassette('backbone', 'CGCT', body(300, 99), 'AATG');
    const plan = planGoldenGate([one, two, three, four], BsaI);
    expect(plan.problems.join(' ')).toMatch(/More than one piece can follow promoter/);
  });

  it('warns about an overhang that is its own reverse complement', () => {
    if (!BsaI) throw new Error('BsaI missing');
    const one = cassette('promoter', 'AATT', body(120, 101), 'GCTT');
    const two = cassette('backbone', 'GCTT', body(200, 102), 'AATT');
    const plan = planGoldenGate([one, two], BsaI);
    expect(plan.problems.join(' ')).toMatch(/AATT overhang.*join itself/);
  });

  it('turns a cassette round when it was built the other way about', () => {
    if (!BsaI) throw new Error('BsaI missing');
    const one = cassette('promoter', 'AATG', body(120, 103), 'GCTT');
    const two = cassette('backbone', 'GCTT', body(200, 104), 'AATG');
    const flipped = piece('backbone', reverseComplement(two.seq));
    const plan = planGoldenGate([one, flipped], BsaI);
    expect(plan.ok).toBe(true);
    expect(plan.order[1]?.flipped).toBe(true);
    expect(plan.order[1]?.leftOverhang).toBe('GCTT');
  });

  it('says when the enzyme also cuts inside a fragment', () => {
    if (!BsaI) throw new Error('BsaI missing');
    const one = cassette('promoter', 'AATG', body(120, 107), 'GCTT');
    const inner = body(100, 108);
    const two = cassette('backbone', 'GCTT', `${inner}GGTCTCAAAAA${inner}`, 'AATG');
    const plan = planGoldenGate([one, two], BsaI);
    expect(plan.ok).toBe(false);
    expect(plan.problems.join(' ')).toMatch(/cuts backbone 3 times/);
  });

  it('refuses a single fragment', () => {
    if (!BsaI) throw new Error('BsaI missing');
    const plan = planGoldenGate([cassette('one', 'AATG', body(50, 105), 'GCTT')], BsaI);
    expect(plan.ok).toBe(false);
    expect(plan.problems.join(' ')).toMatch(/at least two fragments/);
  });
});
