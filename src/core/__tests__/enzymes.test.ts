import { describe, expect, it } from 'vitest';
import { ENZYMES, enzymeByName, findCutSites, uniqueCutters } from '../enzymes';
import type { DnaSequence } from '../types';

const seq = (s: string, topology: DnaSequence['topology'] = 'linear'): DnaSequence => ({
  id: 's', name: 'test', seq: s, topology, features: [], primers: [], history: [],
});

const enzyme = (name: string) => {
  const e = enzymeByName(name);
  if (!e) throw new Error(`${name} missing from the enzyme table`);
  return e;
};

describe('enzyme table', () => {
  it('carries a usable number of enzymes', () => {
    expect(ENZYMES.length).toBeGreaterThan(400);
  });
  it('records EcoRI as G^AATTC with a four-base 5 prime overhang', () => {
    const e = enzyme('EcoRI');
    expect(e.site).toBe('GAATTC');
    expect(e.fst5).toBe(1);
    expect(e.ovhg).toBe(-4);
  });
});

describe('findCutSites', () => {
  it('finds a single EcoRI site and its cut positions', () => {
    const sites = findCutSites(seq('AAAAGAATTCAAAA'), [enzyme('EcoRI')]);
    expect(sites).toHaveLength(1);
    expect(sites[0]).toMatchObject({ siteStart: 4, topCut: 5, bottomCut: 9 });
  });

  it('reports a blunt cutter with both cuts at the same place', () => {
    const sites = findCutSites(seq('TTTCCCGGGTTT'), [enzyme('SmaI')]);
    expect(sites[0]?.topCut).toBe(sites[0]?.bottomCut);
  });

  it('places a BsaI cut outside the recognition site', () => {
    // GGTCTC N^NNNN
    const sites = findCutSites(seq('AAGGTCTCATCGAAA'), [enzyme('BsaI')]);
    expect(sites[0]).toMatchObject({ siteStart: 2, topCut: 9, bottomCut: 13 });
  });

  it('finds a reverse-strand BsaI site with mirrored cut positions', () => {
    // The reverse complement of the case above must give the same cut geometry.
    const sites = findCutSites(seq('TTTCGATGAGACCTT'), [enzyme('BsaI')]);
    expect(sites[0]?.strand).toBe(-1);
    expect(sites[0]).toMatchObject({ siteStart: 7, topCut: 2, bottomCut: 6 });
  });

  it('finds a site that runs across the origin of a circular sequence', () => {
    // GAATTC split as TTC at the end and GAA at the start.
    const sites = findCutSites(seq('TTCAAAAAAAAAGAA', 'circular'), [enzyme('EcoRI')]);
    expect(sites).toHaveLength(1);
    expect(sites[0]?.siteStart).toBe(12);
  });

  it('does not report a spanning site on a linear sequence', () => {
    expect(findCutSites(seq('TTCAAAAAAAAAGAA'), [enzyme('EcoRI')])).toHaveLength(0);
  });

  it('matches ambiguity codes in a recognition site', () => {
    // XcmI is CCANNNNNNNNNTGG
    const sites = findCutSites(seq('AACCAGGGGTTTTTTGGAA'), [enzyme('XcmI')]);
    expect(sites).toHaveLength(1);
  });
});

describe('uniqueCutters', () => {
  it('keeps enzymes that cut once and drops the rest', () => {
    const sites = findCutSites(seq('GAATTCGGGGGAATTCGGGGGATCC'), [enzyme('EcoRI'), enzyme('BamHI')]);
    const unique = uniqueCutters(sites);
    expect(unique.map((c) => c.enzyme.name)).toEqual(['BamHI']);
  });
});
