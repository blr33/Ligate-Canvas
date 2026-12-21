import { describe, expect, it } from 'vitest';
import { digest, endsCompatible, ligate, restrictionClone, reverseComplementFragment } from '../cloning';
import { enzymeByName, findCutSites } from '../enzymes';
import type { DnaSequence } from '../types';

const E = enzymeByName('EcoRI')!;
const B = enzymeByName('BamHI')!;
const S = enzymeByName('SmaI')!;

const mk = (name: string, seq: string, topology: DnaSequence['topology'] = 'circular'): DnaSequence =>
  ({ id: name, name, seq, topology, features: [], primers: [], history: [] });

const plasmid = mk('pVector', 'GAATTC' + 'A'.repeat(30) + 'GGATCC' + 'T'.repeat(30));

describe('digest', () => {
  it('cuts a circular plasmid at two sites into two fragments', () => {
    const fragments = digest(plasmid, [E, B]);
    expect(fragments).toHaveLength(2);
    // 72 bp in total: two 32 bp duplex cores plus two 4-base overhangs each.
    expect(fragments.map((f) => f.seq.length)).toEqual([32, 32]);
  });

  it('gives each fragment the overhang its enzyme leaves', () => {
    const [first, second] = digest(plasmid, [E, B]);
    expect(first?.left).toMatchObject({ overhang: 'AATT', kind: "5'", enzyme: 'EcoRI' });
    expect(first?.right).toMatchObject({ overhang: 'GATC', kind: "5'", enzyme: 'BamHI' });
    expect(second?.left).toMatchObject({ overhang: 'GATC', enzyme: 'BamHI' });
  });

  it('turns a circular sequence cut once into a single linear fragment', () => {
    const fragments = digest(mk('q', 'GAATTC' + 'A'.repeat(40)), [E]);
    expect(fragments).toHaveLength(1);
    expect(fragments[0]?.left.overhang).toBe('AATT');
  });

  it('leaves blunt ends for a blunt cutter', () => {
    const fragments = digest(mk('r', 'CCCGGG' + 'A'.repeat(20) + 'CCCGGG' + 'T'.repeat(20)), [S]);
    expect(fragments.every((f) => f.left.kind === 'blunt' && f.right.kind === 'blunt')).toBe(true);
  });

  it('returns the whole sequence when nothing cuts it', () => {
    const fragments = digest(mk('s', 'AAAATTTTGGGG'), [E]);
    expect(fragments).toHaveLength(1);
    expect(fragments[0]?.seq).toBe('AAAATTTTGGGG');
  });

  it('splits a linear sequence into one more piece than there are cuts', () => {
    const fragments = digest(mk('lin', 'AAGAATTCAA' + 'GGATCC' + 'TT', 'linear'), [E, B]);
    expect(fragments).toHaveLength(3);
    expect(fragments[0]?.left.kind).toBe('blunt');
    expect(fragments[2]?.right.kind).toBe('blunt');
  });
});

describe('endsCompatible', () => {
  it('joins two matching 5 prime overhangs', () => {
    expect(endsCompatible({ overhang: 'AATT', kind: "5'" }, { overhang: 'AATT', kind: "5'" })).toBe(true);
  });
  it('refuses overhangs that are not complementary', () => {
    expect(endsCompatible({ overhang: 'AATT', kind: "5'" }, { overhang: 'GATC', kind: "5'" })).toBe(false);
  });
  it('joins two blunt ends', () => {
    expect(endsCompatible({ overhang: '', kind: 'blunt' }, { overhang: '', kind: 'blunt' })).toBe(true);
  });
  it('refuses a blunt end and an overhang', () => {
    expect(endsCompatible({ overhang: '', kind: 'blunt' }, { overhang: 'AATT', kind: "5'" })).toBe(false);
  });
  it('refuses a 5 prime overhang against a 3 prime one', () => {
    expect(endsCompatible({ overhang: 'TGCA', kind: "5'" }, { overhang: 'TGCA', kind: "3'" })).toBe(false);
  });
});

describe('reverseComplementFragment', () => {
  it('swaps the ends and keeps the overhang readings', () => {
    const [f] = digest(plasmid, [E, B]);
    const flipped = reverseComplementFragment(f!);
    expect(flipped.left).toMatchObject({ overhang: 'GATC' });
    expect(flipped.right).toMatchObject({ overhang: 'AATT' });
    expect(flipped.seq).toHaveLength(f!.seq.length);
  });
});

describe('ligate', () => {
  it('recircularises a plasmid cut once, keeping its length', () => {
    const original = mk('q', 'GAATTC' + 'A'.repeat(40));
    const result = ligate(digest(original, [E]), 'religated');
    expect(result?.circular).toBe(true);
    expect(result?.sequence.seq).toHaveLength(original.seq.length);
    // The product is the original rotated to the cut, so doubling it must contain the original.
    expect((result!.sequence.seq + result!.sequence.seq)).toContain(original.seq);
  });

  it('reassembles both pieces of a two-cut digest into the original plasmid', () => {
    const fragments = digest(plasmid, [E, B]);
    const result = ligate(fragments, 'reassembled');
    expect(result?.circular).toBe(true);
    expect(result?.sequence.seq).toHaveLength(plasmid.seq.length);
    expect(result!.sequence.seq + result!.sequence.seq).toContain(plasmid.seq);
  });

  it('refuses fragments whose ends do not match', () => {
    const [vectorPiece] = digest(plasmid, [E, B]);
    const blunt = digest(mk('b', 'CCCGGG' + 'A'.repeat(20) + 'CCCGGG' + 'T'.repeat(20)), [S])[0];
    expect(ligate([vectorPiece!, blunt!], 'bad')).toBeNull();
  });

  it('records the step in the history', () => {
    const result = ligate(digest(plasmid, [E, B]), 'reassembled');
    expect(result?.sequence.history[0]?.kind).toBe('ligation');
  });
});

describe('restrictionClone', () => {
  const insert = mk('insert', 'TTGAATTC' + 'G'.repeat(20) + 'GGATCCTT', 'linear');

  it('puts the insert into the vector and closes the circle', () => {
    const cloned = restrictionClone(plasmid, insert, [E, B], 'pProduct');
    expect(cloned).not.toBeNull();
    expect(cloned!.result.topology).toBe('circular');
    // 32 bp backbone + 4 + 22 bp insert + 4 = 62 bp.
    expect(cloned!.result.seq).toHaveLength(62);
  });

  it('regenerates both restriction sites at the junctions', () => {
    const cloned = restrictionClone(plasmid, insert, [E, B], 'pProduct')!;
    const sites = findCutSites(cloned.result, [E, B]);
    expect(sites.map((s) => s.enzyme.name).sort()).toEqual(['BamHI', 'EcoRI']);
  });

  it('flips the insert when it only fits the other way round', () => {
    // This insert's ends are in the opposite order to the vector's.
    const flipped = mk('flipped', 'TTGGATCC' + 'G'.repeat(20) + 'GAATTCTT', 'linear');
    const cloned = restrictionClone(plasmid, flipped, [E, B], 'pProduct');
    expect(cloned?.result.topology).toBe('circular');
  });

  it('records the cloning step with both parents', () => {
    const cloned = restrictionClone(plasmid, insert, [E, B], 'pProduct')!;
    const step = cloned.result.history.at(-1);
    expect(step?.kind).toBe('restriction-clone');
    expect(step?.parents).toEqual([plasmid.id, insert.id]);
  });

  it('returns null when no insert fragment fits the vector', () => {
    const wrong = mk('wrong', 'TTCCCGGG' + 'G'.repeat(20) + 'CCCGGGTT', 'linear');
    expect(restrictionClone(plasmid, wrong, [E, B], 'pProduct')).toBeNull();
  });
});
