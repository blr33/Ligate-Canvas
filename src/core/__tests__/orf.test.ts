import { describe, expect, it } from 'vitest';
import { findOrfs, frameRow, frameTranslations, translateRegion } from '../orf';
import { emptySequence, reverseComplement, translate } from '../sequence';
import type { DnaSequence } from '../types';

function doc(seq: string, topology: 'circular' | 'linear' = 'linear'): DnaSequence {
  return { ...emptySequence('pTest'), id: 'seq_test', seq, topology };
}

/** A reading frame of `codons` sense codons, between ATG and TAA. */
function orfDna(codons: number): string {
  return 'ATG' + 'GCT'.repeat(codons - 1) + 'TAA';
}

const PAD = 'TTTTTTTTT'; // nine bases: keeps the frame of what follows at 0

describe('findOrfs', () => {
  it('finds a forward frame and reports where it is', () => {
    const orf = orfDna(60);
    const orfs = findOrfs(doc(PAD + orf + PAD), { minAminoAcids: 50 });
    expect(orfs).toHaveLength(1);
    expect(orfs[0]).toMatchObject({ start: PAD.length, end: PAD.length + orf.length, strand: 1 });
    expect(orfs[0]!.protein.startsWith('M')).toBe(true);
    expect(orfs[0]!.protein.endsWith('*')).toBe(true);
    // 60 sense codons plus the stop.
    expect(orfs[0]!.protein).toHaveLength(61);
  });

  it('reads the same frame off the bases it reports', () => {
    const seq = PAD + orfDna(60) + PAD;
    const orf = findOrfs(doc(seq), { minAminoAcids: 50 })[0]!;
    expect(translate(seq.slice(orf.start, orf.end))).toBe(orf.protein);
  });

  it('finds a frame on the reverse strand and reports it in forward coordinates', () => {
    const seq = PAD + reverseComplement(orfDna(60)) + PAD;
    const orfs = findOrfs(doc(seq), { minAminoAcids: 50 });
    expect(orfs).toHaveLength(1);
    const orf = orfs[0]!;
    expect(orf.strand).toBe(-1);
    expect(orf.start).toBe(PAD.length);
    expect(orf.end).toBe(PAD.length + orfDna(60).length);
    expect(translate(reverseComplement(seq.slice(orf.start, orf.end)))).toBe(orf.protein);
  });

  it('leaves out frames shorter than the minimum', () => {
    const seq = PAD + orfDna(10) + PAD;
    expect(findOrfs(doc(seq), { minAminoAcids: 50 })).toHaveLength(0);
    expect(findOrfs(doc(seq), { minAminoAcids: 5 })).toHaveLength(1);
  });

  it('can report frames that do not begin with ATG', () => {
    // A stop-to-stop stretch with no ATG in it.
    const seq = 'TAA' + 'GCT'.repeat(60) + 'TAA';
    expect(findOrfs(doc(seq), { minAminoAcids: 50 })).toHaveLength(0);
    const open = findOrfs(doc(seq), { minAminoAcids: 50, requireStart: false });
    expect(open.length).toBeGreaterThanOrEqual(1);
  });

  it('finds nothing in a sequence too short to hold a codon', () => {
    expect(findOrfs(doc('AT'))).toEqual([]);
  });
});

describe('frameTranslations', () => {
  it('gives the three frames of a strand', () => {
    const seq = 'ATGGCTTAA' + 'CCCGGGAAA';
    const frames = frameTranslations(doc(seq), 1);
    expect(frames).toHaveLength(3);
    expect(frames[0]).toBe(translate(seq));
    expect(frames[1]).toBe(translate(seq.slice(1)));
    expect(frames[2]).toBe(translate(seq.slice(2)));
  });

  it('reads the reverse strand in its own direction', () => {
    const seq = 'ATGGCTTAACCCGGGAAA';
    expect(frameTranslations(doc(seq), -1)[0]).toBe(translate(reverseComplement(seq)));
  });
});

describe('translateRegion', () => {
  it('honours the strand', () => {
    const seq = 'ATGGCTTAACCCGGGAAA';
    expect(translateRegion(doc(seq), 0, 9, 1)).toBe('MA*');
    expect(translateRegion(doc(seq), 0, 9, -1)).toBe(translate(reverseComplement(seq.slice(0, 9))));
  });
});

describe('findOrfs on a circular sequence', () => {
  const orf = orfDna(60);

  it('finds a frame that runs across the origin', () => {
    // Split the frame so that its first half sits at the end of the sequence.
    const cut = 90;
    const seq = orf.slice(cut) + PAD + orf.slice(0, cut);
    const orfs = findOrfs(doc(seq, 'circular'), { minAminoAcids: 50 });
    expect(orfs).toHaveLength(1);
    expect(orfs[0]).toMatchObject({ start: seq.length - cut, end: orf.length - cut, strand: 1 });
    expect(orfs[0]!.protein).toBe(translate(orf));
  });

  it('does not find that frame when the sequence is linear', () => {
    const cut = 90;
    const seq = orf.slice(cut) + PAD + orf.slice(0, cut);
    expect(findOrfs(doc(seq, 'linear'), { minAminoAcids: 50 })).toHaveLength(0);
  });

  it('reports a frame once, not once per turn', () => {
    const seq = PAD + orf + PAD;
    expect(findOrfs(doc(seq, 'circular'), { minAminoAcids: 50 })).toHaveLength(1);
  });

  it('reports a reverse frame across the origin in forward coordinates', () => {
    const rc = reverseComplement(orf);
    const cut = 90;
    const seq = rc.slice(cut) + PAD + rc.slice(0, cut);
    const orfs = findOrfs(doc(seq, 'circular'), { minAminoAcids: 50 });
    expect(orfs).toHaveLength(1);
    expect(orfs[0]!.strand).toBe(-1);
    expect(orfs[0]!.protein).toBe(translate(orf));
  });
});

describe('frameRow', () => {
  const seq = 'ATGGCTTAACCCGGGAAA';

  it('puts each amino acid on the middle base of its codon', () => {
    // M from ATG at bases 1-3 sits on base 2, A from GCT on base 5.
    expect(frameRow(doc(seq), 0, 9, 0, 1)).toBe(' M  A  * ');
  });

  it('shifts with the frame', () => {
    expect(frameRow(doc(seq), 0, 9, 1, 1)).toBe('  W  L  N');
    expect(frameRow(doc(seq), 0, 9, 2, 1)).toBe('   G  L  ');
  });

  it('carries on in frame on the next line', () => {
    expect(frameRow(doc(seq), 9, 9, 0, 1)).toBe(' P  G  K ');
  });

  it('reads the reverse strand in its own direction', () => {
    const row = frameRow(doc(seq), 0, seq.length, 0, -1);
    // Reverse frame 0 starts at the far end, so its letters read right to left.
    expect(row.replace(/ /g, '').split('').reverse().join('')).toBe(translate(reverseComplement(seq)));
  });
});

it('displays RNA starts and stops in both reading directions', () => {
  expect(frameRow(doc('AUGUAAUAGUGA'), 0, 12, 0, 1)).toBe(' M  *  *  * ');
  expect(frameRow(doc('UCACUAUUACAU'), 0, 12, 0, -1)).toBe(' *  *  *  M ');
});
