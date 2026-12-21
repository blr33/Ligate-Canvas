import { describe, expect, it } from 'vitest';
import { naturalCompare, sortByName } from '../sort';

describe('naturalCompare', () => {
  it('puts a smaller number first however many digits it has', () => {
    expect(naturalCompare('oBLR9', 'oBLR10')).toBeLessThan(0);
    expect(naturalCompare('oBLR215', 'oBLR216')).toBeLessThan(0);
    expect(naturalCompare('oBLR216', 'oBLR215')).toBeGreaterThan(0);
  });

  it('slots a name into its place in a list', () => {
    const names = ['oBLR216', 'oBLR214', 'oBLR215', 'oBLR9'];
    expect(sortByName(names, (n) => n)).toEqual(['oBLR9', 'oBLR214', 'oBLR215', 'oBLR216']);
  });

  it('ignores case', () => {
    expect(naturalCompare('primer_a', 'Primer_B')).toBeLessThan(0);
  });

  it('is zero for the same name', () => {
    expect(naturalCompare('oBLR1', 'oBLR1')).toBe(0);
  });

  it('orders text before the same text with more after it', () => {
    expect(naturalCompare('M13', 'M13 forward')).toBeLessThan(0);
  });

  it('sorts a mixed list the way it reads', () => {
    const names = ['p2', 'p10', 'p1', 'alpha', 'Beta', 'p1a'];
    expect(sortByName(names, (n) => n)).toEqual(['alpha', 'Beta', 'p1', 'p1a', 'p2', 'p10']);
  });
});
