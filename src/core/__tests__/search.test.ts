import { describe, expect, it } from 'vitest';
import { findMatches, search } from '../search';
import type { DnaSequence, Item, NotebookEntry, ProteinSequence } from '../types';

function dna(name: string, seq: string, topology: 'circular' | 'linear' = 'linear'): DnaSequence {
  return {
    id: name, name, seq, topology,
    features: [{ id: 'f1', name: 'lac promoter', type: 'promoter', start: 2, end: 6, strand: 1 }],
    primers: [{ id: 'p1', name: 'M13 forward', sequence: 'GTAAAACGACGGCCAGT' }],
    history: [],
  };
}

const protein: ProteinSequence = {
  id: 'prot', kind: 'protein', name: 'GFP', seq: 'MSKGEELFTGV', features: [], history: [],
};

const note: NotebookEntry = {
  id: 'note', kind: 'notebook', name: 'Monday',
  blocks: [{ id: 'b1', kind: 'text', text: 'Digested pDemo with EcoRI and ran a gel.' }],
  createdAt: '2026-01-01T00:00:00Z', updatedAt: '2026-01-01T00:00:00Z', links: [],
};

describe('findMatches', () => {
  it('finds every occurrence', () => {
    expect(findMatches('AAGGAAGG', 'AAGG')).toEqual([0, 4]);
  });

  it('finds overlapping occurrences', () => {
    expect(findMatches('AAAA', 'AA')).toEqual([0, 1, 2]);
  });

  it('reads IUPAC codes in the query', () => {
    expect(findMatches('ACGTACAT', 'ACNT')).toEqual([0, 4]);
  });

  it('runs past the origin of a circular sequence', () => {
    expect(findMatches('GGGGAT', 'ATGG', true)).toEqual([4]);
  });

  it('does not run past the end of a linear one', () => {
    expect(findMatches('GGGGAT', 'ATGG', false)).toEqual([]);
  });
});

describe('search', () => {
  const items: Item[] = [dna('pDemo', 'GGCCAAGGTTCCGGAATTCCAA'), protein, note];

  it('finds nothing for an empty query', () => {
    expect(search(items, '   ').hits).toEqual([]);
  });

  it('matches names', () => {
    const result = search(items, 'pdem');
    expect(result.asSequence).toBe(false);
    expect(result.hits[0]).toMatchObject({ itemName: 'pDemo', kind: 'name' });
  });

  it('matches feature and primer names', () => {
    expect(search(items, 'lac').hits[0]).toMatchObject({ kind: 'feature', start: 2, end: 6 });
    expect(search(items, 'M13').hits[0]).toMatchObject({ kind: 'primer' });
  });

  it('matches text in a notebook entry, with the words around it', () => {
    const hit = search(items, 'EcoRI').hits.find((h) => h.kind === 'text');
    expect(hit?.detail).toContain('Digested pDemo with EcoRI');
  });

  it('reads a long run of bases as a sequence, not as a name', () => {
    const result = search(items, 'GGAATTCC');
    expect(result.asSequence).toBe(true);
    expect(result.hits[0]).toMatchObject({ kind: 'sequence', start: 12, strand: 1 });
  });

  it('finds the reverse strand as well', () => {
    const result = search([dna('pDemo', 'TTTTTTGGAATTCCTTTTTT')], 'GGAATTCC');
    // The query is its own reverse complement here, so it is reported once.
    expect(result.hits).toHaveLength(1);

    const asymmetric = search([dna('pDemo', 'TTTTTTGCCATGGTTTTTTT')], 'ACCATGGC');
    expect(asymmetric.hits[0]).toMatchObject({ strand: -1 });
  });

  it('finds bases inside a primer even when the template lacks them', () => {
    const result = search([dna('pDemo', 'TTTTTTTTTTTT')], 'GTAAAACGACGGCCAGT');
    expect(result.hits[0]).toMatchObject({ kind: 'primer' });
  });

  it('searches proteins by residue', () => {
    const result = search(items, 'KGEELFTG');
    expect(result.hits[0]).toMatchObject({ itemName: 'GFP', start: 2 });
  });

  it('is not confused by lower case or spaces in a pasted sequence', () => {
    expect(search(items, ' ggaat tcc ').asSequence).toBe(true);
  });
});
