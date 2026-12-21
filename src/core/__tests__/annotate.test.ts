import { describe, expect, it } from 'vitest';
import { BUILTIN_PARTS, detectParts, libraryFromDocuments, peptidePatterns } from '../annotate';
import { emptySequence, reverseComplement } from '../sequence';
import type { DnaSequence } from '../types';

const T7 = 'TAATACGACTCACTATAG';
const LOXP = 'ATAACTTCGTATAATGTATGCTATACGAAGTTAT';
const FILLER = 'ACGTTGCAATCGGATCCAATTGCATGCATGCAGTACGTTACGATCAGGCATTAGCCATGG';

function doc(seq: string, topology: 'circular' | 'linear' = 'linear'): DnaSequence {
  return { ...emptySequence('pTest'), id: 'seq_test', seq, topology };
}

describe('peptidePatterns', () => {
  it('covers every codon of a peptide', () => {
    expect(peptidePatterns('HHHHHH')).toEqual(['CAYCAYCAYCAYCAYCAY']);
    expect(peptidePatterns('M')).toEqual(['ATG']);
  });

  it('splits the amino acids whose codons no single IUPAC code spans', () => {
    // Leucine is CTN or TTR, so two residues give four patterns.
    expect(peptidePatterns('LL')).toHaveLength(4);
    expect(peptidePatterns('LL')).toContain('CTNTTR');
  });

  it('gives nothing for a letter that is not an amino acid', () => {
    expect(peptidePatterns('HJH')).toEqual([]);
  });
});

describe('detectParts', () => {
  it('finds a DNA element on the forward strand', () => {
    const hits = detectParts(doc(FILLER + T7 + FILLER));
    const t7 = hits.find((h) => h.name === 'T7 promoter');
    expect(t7).toBeDefined();
    expect(t7!.start).toBe(FILLER.length);
    expect(t7!.end).toBe(FILLER.length + T7.length);
    expect(t7!.strand).toBe(1);
  });

  it('finds the same element on the reverse strand', () => {
    const hits = detectParts(doc(FILLER + reverseComplement(T7) + FILLER));
    const t7 = hits.find((h) => h.name === 'T7 promoter');
    expect(t7?.strand).toBe(-1);
    expect(t7?.start).toBe(FILLER.length);
  });

  it('finds a tag whatever codons it was written in', () => {
    // Two different ways of writing a histidine tag; both must be found.
    for (const his of ['CATCACCATCACCATCAC', 'CACCACCACCACCACCAC']) {
      const hits = detectParts(doc(FILLER + his + FILLER));
      expect(hits.map((h) => h.name)).toContain('6xHis tag');
    }
  });

  it('reports a tag once, not once per codon pattern', () => {
    // Thrombin's LVPRGS has two leucine and two arginine codon families.
    const site = 'CTGGTGCCGCGCGGCAGC';
    const hits = detectParts(doc(FILLER + site + FILLER)).filter((h) => h.name === 'Thrombin site');
    expect(hits).toHaveLength(1);
  });

  it('finds a part that runs across the origin of a circular sequence', () => {
    const half = Math.floor(LOXP.length / 2);
    const seq = LOXP.slice(half) + FILLER + LOXP.slice(0, half);
    const hits = detectParts(doc(seq, 'circular'));
    const lox = hits.find((h) => h.name === 'loxP');
    expect(lox).toBeDefined();
    expect(lox!.start).toBe(seq.length - half);
    expect(lox!.end).toBe(half);
  });

  it('does not find a part across the origin when the sequence is linear', () => {
    const half = Math.floor(LOXP.length / 2);
    const seq = LOXP.slice(half) + FILLER + LOXP.slice(0, half);
    expect(detectParts(doc(seq, 'linear')).map((h) => h.name)).not.toContain('loxP');
  });

  it('marks a part the document already annotates', () => {
    const seq = FILLER + T7 + FILLER;
    const annotated: DnaSequence = {
      ...doc(seq),
      features: [{ id: 'f1', name: 'T7 promoter', type: 'promoter', start: FILLER.length, end: FILLER.length + T7.length, strand: 1 }],
    };
    expect(detectParts(annotated).find((h) => h.name === 'T7 promoter')?.alreadyPresent).toBe(true);
  });

  it('finds nothing in a sequence with no known parts', () => {
    expect(detectParts(doc(FILLER))).toEqual([]);
  });

  it('returns hits in sequence order', () => {
    const hits = detectParts(doc(FILLER + LOXP + FILLER + T7 + FILLER));
    expect(hits.map((h) => h.name)).toEqual(['loxP', 'T7 promoter']);
  });

  it('every built-in pattern is valid DNA', () => {
    for (const part of BUILTIN_PARTS) {
      expect(part.pattern).toMatch(/^[ACGTRYSWKMBDHVN]+$/);
      expect(part.pattern.length).toBeGreaterThanOrEqual(12);
    }
  });
});

describe('libraryFromDocuments', () => {
  const vector: DnaSequence = {
    ...doc(FILLER + T7 + FILLER),
    id: 'seq_vector',
    name: 'pVector',
    features: [{ id: 'f1', name: 'cargo', type: 'CDS', start: 0, end: FILLER.length, strand: 1 }],
  };

  it('turns another open sequence into a library', () => {
    const library = libraryFromDocuments([vector]);
    expect(library).toHaveLength(1);
    expect(library[0]).toMatchObject({ name: 'cargo', pattern: FILLER, source: 'from pVector' });
  });

  it('leaves out the sequence being annotated', () => {
    expect(libraryFromDocuments([vector], 'seq_vector')).toEqual([]);
  });

  it('finds a long part that the built-in set does not know', () => {
    const target = doc('GGGG' + FILLER + 'TTTT');
    const hits = detectParts(target, libraryFromDocuments([vector]));
    expect(hits).toHaveLength(1);
    expect(hits[0]).toMatchObject({ name: 'cargo', start: 4, end: 4 + FILLER.length });
  });

  it('skips features too short to identify anything', () => {
    const tiny: DnaSequence = { ...vector, features: [{ id: 'f2', name: 'tiny', type: 'misc_feature', start: 0, end: 6, strand: 1 }] };
    expect(libraryFromDocuments([tiny])).toEqual([]);
  });
});
