import { describe, expect, it } from 'vitest';
import {
  composition, extinctionCoefficient, hydrophobicFraction, isoelectricPoint,
  molecularWeight, netCharge, normalizeProtein, residueColor, residueCount,
} from '../protein';

describe('normalizeProtein', () => {
  it('keeps residues and stops, and drops everything else', () => {
    expect(normalizeProtein(' mk-v*  \n12lL ')).toBe('MKV*LL');
  });
});

describe('molecularWeight', () => {
  it('is a single residue plus a water', () => {
    // Glycine: 57.0519 + 18.0153.
    expect(molecularWeight('G')).toBeCloseTo(75.07, 2);
  });

  it('adds up along the chain and ignores stops', () => {
    expect(molecularWeight('GG*')).toBeCloseTo(132.12, 2);
  });

  it('is zero for an empty chain', () => {
    expect(molecularWeight('')).toBe(0);
  });
});

describe('isoelectricPoint', () => {
  it('is high for a chain of lysines and low for a chain of glutamates', () => {
    expect(isoelectricPoint('KKKKK')).toBeGreaterThan(10);
    expect(isoelectricPoint('EEEEE')).toBeLessThan(4.5);
  });

  it('is the pH at which the net charge is zero', () => {
    const seq = 'MKWVTFISLLFLFSSAYSRGVFRRDAHKSE';
    expect(netCharge(seq, isoelectricPoint(seq))).toBeCloseTo(0, 3);
  });

  it('falls as acidic residues are added', () => {
    const basic = isoelectricPoint('MKKAG');
    const mixed = isoelectricPoint('MKKAGDDDD');
    expect(mixed).toBeLessThan(basic);
  });
});

describe('extinctionCoefficient', () => {
  it('counts tryptophans and tyrosines', () => {
    expect(extinctionCoefficient('WWY').reduced).toBe(5500 * 2 + 1490);
  });

  it('adds 125 for every pair of cysteines when they are oxidised', () => {
    const e = extinctionCoefficient('WCCCC');
    expect(e.oxidized - e.reduced).toBe(250);
  });
});

describe('composition', () => {
  it('reports counts and shares, most frequent first', () => {
    const rows = composition('AAAG');
    expect(rows[0]).toMatchObject({ code: 'A', count: 3 });
    expect(rows[0]?.fraction).toBeCloseTo(0.75, 6);
    expect(rows).toHaveLength(2);
  });

  it('ignores letters that are not residues', () => {
    expect(residueCount('AAZ*')).toBe(2);
    expect(composition('AAZ*')).toHaveLength(1);
  });
});

describe('hydrophobicFraction', () => {
  it('counts nonpolar and aromatic side chains', () => {
    expect(hydrophobicFraction('AVFS')).toBeCloseTo(0.75, 6);
    expect(hydrophobicFraction('')).toBe(0);
  });
});

describe('residueColor', () => {
  it('gives every amino acid, and the stop, a colour of its own', () => {
    const codes = [...'ACDEFGHIKLMNPQRSTVWY'];
    const colors = new Set(codes.map((c) => residueColor(c)));
    expect(colors.size).toBe(codes.length);
    expect(residueColor('*')).not.toBe(residueColor('A'));
  });
  it('falls back to grey for anything else', () => {
    expect(residueColor('?')).toBe(residueColor('X'));
  });
});
