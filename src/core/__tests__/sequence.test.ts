import { describe, expect, it } from 'vitest';
import {
  complement, gcContent, reverseComplement, setOrigin, subsequence, translate,
} from '../sequence';
import type { DnaSequence } from '../types';

const circular = (seq: string): DnaSequence => ({
  id: 's', name: 'test', seq, topology: 'circular', features: [], primers: [], history: [],
});

describe('complement', () => {
  it('complements each base', () => {
    expect(complement('ATGC')).toBe('TACG');
  });
  it('handles ambiguity codes', () => {
    expect(complement('RYKMN')).toBe('YRMKN');
  });
});

describe('reverseComplement', () => {
  it('reverses and complements', () => {
    expect(reverseComplement('ATGGC')).toBe('GCCAT');
  });
  it('is its own inverse', () => {
    const s = 'ATGCGTACCGGATT';
    expect(reverseComplement(reverseComplement(s))).toBe(s);
  });
});

describe('gcContent', () => {
  it('counts G and C only', () => {
    expect(gcContent('GGCCAATT')).toBeCloseTo(0.5);
  });
  it('ignores ambiguity codes in the total', () => {
    expect(gcContent('GCNN')).toBeCloseTo(1);
  });
});

describe('subsequence', () => {
  it('wraps past the origin on a circular sequence', () => {
    expect(subsequence(circular('ATGCAAAA'), 6, 10)).toBe('AAAT');
  });
  it('clamps on a linear sequence', () => {
    const linear: DnaSequence = { ...circular('ATGC'), topology: 'linear' };
    expect(subsequence(linear, 2, 10)).toBe('GC');
  });
});

describe('setOrigin', () => {
  it('rotates the sequence and moves features with it', () => {
    const s: DnaSequence = {
      ...circular('AAAATTTT'),
      features: [{ id: 'f', name: 'T run', type: 'misc_feature', start: 4, end: 8, strand: 1 }],
    };
    const moved = setOrigin(s, 4);
    expect(moved.seq).toBe('TTTTAAAA');
    expect(moved.features[0]).toMatchObject({ start: 0, end: 4 });
  });
});

describe('translate', () => {
  it('translates codons and stops', () => {
    expect(translate('ATGGCTTAA')).toBe('MA*');
  });
  it('ignores a trailing partial codon', () => {
    expect(translate('ATGGC')).toBe('M');
  });
});
