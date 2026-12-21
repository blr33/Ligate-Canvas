import { describe, expect, it } from 'vitest';
import { asForm, deleteRange, duplicate, insertBases, replaceRange, selectionAs } from '../edit';
import type { DnaSequence } from '../types';

function doc(seq = 'AAAACCCCGGGGTTTT'): DnaSequence {
  return {
    id: 'd1',
    name: 'test',
    seq,
    topology: 'linear',
    features: [
      { id: 'f1', name: 'early', type: 'misc_feature', start: 0, end: 4, strand: 1 },
      { id: 'f2', name: 'middle', type: 'misc_feature', start: 4, end: 8, strand: 1 },
      { id: 'f3', name: 'late', type: 'misc_feature', start: 12, end: 16, strand: 1 },
    ],
    primers: [],
    history: [],
  };
}

describe('insertBases', () => {
  it('puts the bases in and moves what follows', () => {
    const after = insertBases(doc(), 4, 'gg');
    expect(after.seq).toBe('AAAAGGCCCCGGGGTTTT');
    expect(after.features.find((f) => f.id === 'f1')).toMatchObject({ start: 0, end: 4 });
    expect(after.features.find((f) => f.id === 'f3')).toMatchObject({ start: 14, end: 18 });
  });

  it('grows a feature that spans the insertion point', () => {
    const after = insertBases(doc(), 6, 'TT');
    expect(after.features.find((f) => f.id === 'f2')).toMatchObject({ start: 4, end: 10 });
  });

  it('records the edit in the history', () => {
    expect(insertBases(doc(), 0, 'A').history.at(-1)?.description).toBe('Inserted 1 bases at 1.');
  });
});

describe('deleteRange', () => {
  it('removes the bases and pulls the rest back', () => {
    const after = deleteRange(doc(), 4, 8);
    expect(after.seq).toBe('AAAAGGGGTTTT');
    expect(after.features.find((f) => f.id === 'f3')).toMatchObject({ start: 8, end: 12 });
  });

  it('drops a feature that was wholly inside the deletion', () => {
    expect(deleteRange(doc(), 4, 8).features.map((f) => f.id)).toEqual(['f1', 'f3']);
  });

  it('shortens a feature that was partly deleted', () => {
    const after = deleteRange(doc(), 6, 10);
    expect(after.features.find((f) => f.id === 'f2')).toMatchObject({ start: 4, end: 6 });
  });
});

describe('replaceRange', () => {
  it('swaps one stretch for another of a different length', () => {
    const after = replaceRange(doc(), 4, 8, 'tt');
    expect(after.seq).toBe('AAAATTGGGGTTTT');
  });

  it('ignores anything in the replacement that is not a base', () => {
    expect(replaceRange(doc(''), 0, 0, 'ac 12\ngt').seq).toBe('ACGT');
  });
});

describe('duplicate', () => {
  it('gives the copy its own ids and names the original as its parent', () => {
    const copy = duplicate(doc(), 'test copy');
    expect(copy.id).not.toBe('d1');
    expect(copy.features.map((f) => f.id)).not.toContain('f1');
    expect(copy.history.at(-1)?.parents).toEqual(['d1']);
  });
});

describe('asForm', () => {
  it('converts between the forms a bench scientist copies', () => {
    expect(asForm('atgc', 'bases')).toBe('ATGC');
    expect(asForm('ATGC', 'reverseComplement')).toBe('GCAT');
    expect(asForm('ATGC', 'complement')).toBe('TACG');
    expect(asForm('ATGC', 'rna')).toBe('AUGC');
    expect(asForm('AUGC', 'cdna')).toBe('ATGC');
    expect(asForm('ATGAAA', 'protein')).toBe('MK');
  });

  it('reads RNA as protein by reverse transcribing it first', () => {
    expect(asForm('AUGAAA', 'protein')).toBe('MK');
  });
});

describe('selectionAs', () => {
  it('reads the selected bases in the form asked for', () => {
    expect(selectionAs(doc(), 0, 4, 'reverseComplement')).toBe('TTTT');
  });
});

import { cleanPastedBases, copySpecial, threeLetter } from '../edit';

describe('copySpecial', () => {
  it('gives each form of the selection', () => {
    expect(copySpecial('ATGAAATAA', 'reverseComplement')).toBe('TTATTTCAT');
    expect(copySpecial('ATGC', 'complement')).toBe('TACG');
    expect(copySpecial('ATGAAATAA', 'translation')).toBe('MK*');
    expect(copySpecial('ATGAAATAA', 'translation3')).toBe('MetLysTer');
    expect(copySpecial('TTATTTCAT', 'translationReverse')).toBe('MK*');
    expect(copySpecial('ATGT', 'rna')).toBe('AUGU');
    expect(copySpecial('ACGT', 'fasta', 'pUC19 1-4')).toBe('>pUC19 1-4\nACGT\n');
  });
  it('writes unknown residues as Xaa', () => {
    expect(threeLetter('MXZ')).toBe('MetXaaXaa');
  });
});

describe('cleanPastedBases', () => {
  it('keeps bases and drops numbers, spaces and FASTA headers', () => {
    expect(cleanPastedBases('>seq one\n  1 atgc nnry\n 11 ggcc\n').bases).toBe('ATGCNNRYGGCC');
  });
  it('reads RNA as DNA', () => {
    expect(cleanPastedBases('AUGC').bases).toBe('ATGC');
  });
  it('refuses text that is not sequence', () => {
    const result = cleanPastedBases('hello world');
    expect(result.bases).toBe('');
    expect(result.rejected).toContain('E');
  });
});
