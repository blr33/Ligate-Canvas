import { describe, expect, it } from 'vitest';
import { digestLane, ladderLane, LADDER_1KB, migration, simulateGel } from '../gel';
import { enzymeByName } from '../enzymes';
import { emptySequence } from '../sequence';
import type { DnaSequence } from '../types';

const EcoRI = enzymeByName('EcoRI')!;
const BamHI = enzymeByName('BamHI')!;

/** A circular sequence with an EcoRI site and a BamHI site a known distance apart. */
function plasmid(): DnaSequence {
  const filler = (n: number) => 'ATCGTTACGA'.repeat(Math.ceil(n / 10)).slice(0, n);
  const seq = 'GAATTC' + filler(594) + 'GGATCC' + filler(394);
  return { ...emptySequence('pGel'), id: 'seq_gel', seq, topology: 'circular' };
}

describe('migration', () => {
  it('moves shorter fragments further', () => {
    expect(migration(500)).toBeGreaterThan(migration(5000));
    expect(migration(1000)).toBeGreaterThan(migration(2000));
  });

  it('falls with the logarithm of the length, not the length', () => {
    // Equal ratios should be equally spaced while inside the gel's range.
    const a = migration(1000) - migration(2000);
    const b = migration(2000) - migration(4000);
    expect(Math.abs(a - b)).toBeLessThan(0.01);
  });

  it('keeps every band on the gel', () => {
    for (const length of [1, 10, 500, 50000, 10_000_000]) {
      expect(migration(length)).toBeGreaterThanOrEqual(0.05);
      expect(migration(length)).toBeLessThanOrEqual(0.95);
    }
  });

  it('spreads short fragments further apart on a stronger gel', () => {
    const weak = migration(200, 0.8) - migration(400, 0.8);
    const strong = migration(200, 2) - migration(400, 2);
    expect(strong).toBeGreaterThan(weak);
  });
});

describe('ladderLane', () => {
  it('has a band for every size, largest first', () => {
    const lane = ladderLane(LADDER_1KB);
    expect(lane.bands).toHaveLength(LADDER_1KB.length);
    expect(lane.bands.map((b) => b.length)).toEqual([...LADDER_1KB].sort((a, b) => b - a));
    expect(lane.bands[0]!.distance).toBeLessThan(lane.bands.at(-1)!.distance);
  });
});

describe('digestLane', () => {
  it('cuts a circular plasmid in two and reports both fragments', () => {
    const lane = digestLane(plasmid(), [EcoRI, BamHI]);
    expect(lane.name).toBe('EcoRI + BamHI');
    expect(lane.uncut).toBeUndefined();
    expect(lane.bands).toHaveLength(2);
    // The two fragments together are the whole plasmid.
    expect(lane.bands.reduce((sum, b) => sum + b.length * b.count, 0)).toBe(1000);
  });

  it('marks a lane the enzymes do not cut', () => {
    const lane = digestLane(plasmid(), []);
    expect(lane.uncut).toBe(true);
    expect(lane.bands).toHaveLength(1);
    expect(lane.bands[0]!.length).toBe(1000);
  });

  it('marks a single cut of a circle as one linear band', () => {
    const lane = digestLane(plasmid(), [EcoRI]);
    expect(lane.uncut).toBe(true);
    expect(lane.bands[0]!.length).toBe(1000);
  });

  it('counts fragments of the same length as one band', () => {
    // Two EcoRI sites exactly half a plasmid apart give two equal fragments.
    const half = 'GAATTC' + 'ATCGTTACGA'.repeat(49) + 'ATCG';
    const doc: DnaSequence = { ...emptySequence('pEven'), id: 'e', seq: half + half, topology: 'circular' };
    const lane = digestLane(doc, [EcoRI]);
    expect(lane.bands).toHaveLength(1);
    expect(lane.bands[0]).toMatchObject({ length: 500, count: 2 });
  });
});

describe('simulateGel', () => {
  it('lays out a ladder, the uncut sequence and each digest', () => {
    const lanes = simulateGel(plasmid(), [[EcoRI], [EcoRI, BamHI]]);
    expect(lanes.map((l) => l.name)).toEqual(['Ladder', 'Uncut', 'EcoRI', 'EcoRI + BamHI']);
  });
});
