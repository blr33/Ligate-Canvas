import { describe, expect, it } from 'vitest';
import { buildLineage, parentsOf, relationTo } from '../lineage';
import type { DnaSequence, Item, ProteinSequence } from '../types';

function dna(id: string, parents?: string[]): DnaSequence {
  return {
    id,
    name: id,
    seq: 'ATGC',
    topology: 'linear',
    features: [],
    primers: [],
    history: parents
      ? [{ id: `${id}-step`, kind: 'restriction_clone', description: 'made', at: '2026-01-01T00:00:00Z', parents }]
      : [],
  };
}

function protein(id: string, from: string): ProteinSequence {
  return {
    id,
    kind: 'protein',
    name: id,
    seq: 'MK',
    features: [],
    history: [],
    translatedFrom: { documentId: from, documentName: from, start: 0, end: 6, strand: 1 },
  };
}

describe('parentsOf', () => {
  it('reads the parents recorded in history', () => {
    expect(parentsOf(dna('child', ['vector', 'insert']))).toEqual(['vector', 'insert']);
  });

  it('reads the sequence a protein was translated from', () => {
    expect(parentsOf(protein('p', 'pDemo'))).toEqual(['pDemo']);
  });

  it('never reports an item as its own parent', () => {
    expect(parentsOf(dna('self', ['self']))).toEqual([]);
  });
});

describe('relationTo', () => {
  it('says how the child was made', () => {
    expect(relationTo(dna('child', ['vector']), 'vector')).toBe('restriction clone');
    expect(relationTo(protein('p', 'pDemo'), 'pDemo')).toBe('translated from');
  });
});

describe('buildLineage', () => {
  it('hangs an item under the one it was made from', () => {
    const tree = buildLineage([dna('vector'), dna('product', ['vector'])]);
    expect(tree).toHaveLength(1);
    expect(tree[0]?.item.id).toBe('vector');
    expect(tree[0]?.children[0]?.item.id).toBe('product');
    expect(tree[0]?.children[0]?.relation).toBe('restriction clone');
  });

  it('leaves an item at the top when its parent is in another folder', () => {
    const tree = buildLineage([dna('product', ['vector'])]);
    expect(tree).toHaveLength(1);
    expect(tree[0]?.relation).toBeUndefined();
  });

  it('nests further generations', () => {
    const tree = buildLineage([dna('a'), dna('b', ['a']), dna('c', ['b'])]);
    expect(tree[0]?.children[0]?.children[0]?.item.id).toBe('c');
  });

  it('does not loop when two items name each other', () => {
    const items: Item[] = [dna('a', ['b']), dna('b', ['a'])];
    const tree = buildLineage(items);
    const count = (nodes: ReturnType<typeof buildLineage>): number =>
      nodes.reduce((n, node) => n + 1 + count(node.children), 0);
    expect(count(tree)).toBe(2);
  });
});
