import { describe, expect, it } from 'vitest';
import {
  GENETIC_CODE,
  SYNONYMS,
  cai,
  codonsOf,
  optimizeCoding,
  parseCodonTable,
  rareCodons,
  relativeAdaptiveness,
  usageFromSequences,
} from '../codon';
import { enzymeByName } from '../enzymes';
import { translate } from '../sequence';
import type { DnaSequence } from '../types';

function doc(name: string, seq: string, features: DnaSequence['features'] = []): DnaSequence {
  return { id: name, name, seq, topology: 'linear', features, primers: [], history: [] };
}

/** A reference that uses one codon per amino acid, so the answer is known. */
function singleCodonUsage(): ReturnType<typeof parseCodonTable> {
  const lines: string[] = [];
  for (const [aa, family] of Object.entries(SYNONYMS)) {
    family.forEach((codon, i) => lines.push(`${codon} ${i === 0 ? 100 : 1}`));
    void aa;
  }
  return parseCodonTable(lines.join('\n'), 'test host');
}

describe('the genetic code', () => {
  it('has 64 codons and the usual start and stops', () => {
    expect(Object.keys(GENETIC_CODE)).toHaveLength(64);
    expect(GENETIC_CODE.ATG).toBe('M');
    expect(GENETIC_CODE.TGG).toBe('W');
    expect([GENETIC_CODE.TAA, GENETIC_CODE.TAG, GENETIC_CODE.TGA]).toEqual(['*', '*', '*']);
    expect(SYNONYMS.L).toHaveLength(6);
    expect(SYNONYMS.M).toEqual(['ATG']);
  });

  it('agrees with the translation the rest of the app uses', () => {
    const seq = 'ATGGCTTTACGTAAGGGCTGCTAA';
    expect(codonsOf(seq).map((c) => GENETIC_CODE[c]).join('')).toBe(translate(seq));
  });
});

describe('measuring codon usage', () => {
  it('counts the coding regions rather than the whole plasmid', () => {
    const gene = 'ATGGCTGCTGCTTAA';
    const plasmid = doc('p', `GGGGGGGGGG${gene}GGGGGGGGGG`, [
      { id: 'f', name: 'gene', type: 'CDS', start: 10, end: 10 + gene.length, strand: 1 },
    ]);
    const usage = usageFromSequences([plasmid]);
    expect(usage.counts.GCT).toBe(3);
    expect(usage.counts.GGG ?? 0).toBe(0);
    expect(usage.totalCodons).toBe(5);
  });

  it('reads a gene on the lower strand the right way round', () => {
    const gene = 'ATGGCTGCTTAA';
    const reverse = 'TTAAGCAGCCAT';
    const plasmid = doc('p', reverse, [
      { id: 'f', name: 'gene', type: 'CDS', start: 0, end: reverse.length, strand: -1 },
    ]);
    expect(usageFromSequences([plasmid]).counts.GCT).toBe(2);
    void gene;
  });

  it('falls back to the whole sequence when nothing is marked as coding', () => {
    expect(usageFromSequences([doc('p', 'ATGGCTTAA')]).totalCodons).toBe(3);
  });

  it('reads a pasted table, in frequencies or counts, with U for T', () => {
    const usage = parseCodonTable('UUU 0.46\nUUC 0.54\nGCU 12.3\nnot a codon 9');
    expect(usage.counts.TTT).toBe(0.46);
    expect(usage.counts.TTC).toBe(0.54);
    expect(usage.counts.GCT).toBe(12.3);
    expect(Object.keys(usage.counts)).toHaveLength(3);
  });

  it('reads a Kazusa-style line with counts in brackets', () => {
    const usage = parseCodonTable('UUU 22.4(  1234)  UUC 16.6(   914)');
    expect(usage.counts.TTT).toBe(22.4);
    expect(usage.counts.TTC).toBe(16.6);
  });
});

describe('relative adaptiveness and the adaptation index', () => {
  it('gives the commonest codon of each amino acid a weight of 1', () => {
    const usage = parseCodonTable('GCT 90\nGCC 10\nGCA 0\nGCG 0');
    const w = relativeAdaptiveness(usage);
    expect(w.GCT).toBe(1);
    expect(w.GCC).toBeCloseTo(10 / 90, 6);
    expect(w.GCA).toBe(0);
  });

  it('scores a gene that uses only favourite codons at 1', () => {
    const usage = singleCodonUsage();
    const best = Object.entries(SYNONYMS)
      .filter(([aa]) => aa !== '*')
      .map(([, family]) => family[0] as string)
      .join('');
    expect(cai(best, usage)).toBeCloseTo(1, 6);
  });

  it('scores a gene that avoids them below 1', () => {
    const usage = parseCodonTable('GCT 90\nGCC 10\nGCA 1\nGCG 1\nATG 10\nTGG 10');
    expect(cai('GCCGCCGCC', usage)).toBeCloseTo(10 / 90, 5);
    // Methionine and tryptophan have no synonym, so they are left out.
    expect(cai('ATGTGG', usage)).toBe(0);
  });

  it('lists the codons the host hardly uses', () => {
    const usage = parseCodonTable('GCT 90\nGCC 10\nGCA 1\nGCG 1');
    const rare = rareCodons('GCTGCAGCT', usage, 0.2);
    expect(rare).toHaveLength(1);
    expect(rare[0]?.position).toBe(1);
    expect(rare[0]?.codon).toBe('GCA');
  });
});

describe('optimising a coding sequence', () => {
  const usage = singleCodonUsage();

  it('keeps the protein exactly as it was', () => {
    const gene = 'ATGGCGTTGCGTAAGGGATGCCATTGGTAA';
    const result = optimizeCoding(gene, { usage });
    expect(translate(result.seq)).toBe(translate(gene));
    expect(result.seq).toHaveLength(gene.length);
  });

  it('raises the adaptation index', () => {
    const gene = 'ATGGCGTTGCGTAAGGGATGCCATTGGTAA';
    const result = optimizeCoding(gene, { usage });
    expect(result.caiAfter).toBeGreaterThan(result.caiBefore);
    expect(result.caiAfter).toBeCloseTo(1, 6);
    expect(result.changed).toBeGreaterThan(0);
  });

  it('changes nothing when the gene is already optimal', () => {
    const gene = 'ATGGCTTTACGTAAAGGCTGCCATTGGTAA';
    const once = optimizeCoding(gene, { usage });
    const twice = optimizeCoding(once.seq, { usage });
    expect(twice.seq).toBe(once.seq);
    expect(twice.changed).toBe(0);
  });

  it('takes out a restriction site that was asked to be avoided', () => {
    const EcoRI = enzymeByName('EcoRI');
    if (!EcoRI) throw new Error('EcoRI missing');
    // GAA TTC is Glu then Phe, and both have a synonym, so the site can go.
    const gene = 'ATGGAATTCGAATTCGGCTAA';
    const plain = optimizeCoding(gene, { usage });
    const avoided = optimizeCoding(gene, { usage, avoid: [EcoRI] });
    expect(avoided.seq).not.toContain('GAATTC');
    expect(translate(avoided.seq)).toBe(translate(gene));
    void plain;
  });

  it('breaks up a long run of one base', () => {
    const gene = `ATG${'AAA'.repeat(6)}TAA`;
    const result = optimizeCoding(gene, { usage, maxRun: 4 });
    expect(/A{5,}/.test(result.seq)).toBe(false);
    expect(translate(result.seq)).toBe(translate(gene));
  });

  it('says when a rule could not be met rather than breaking the protein', () => {
    // Tryptophan is only ever TGG, so a rule against two identical bases in a
    // row cannot be met there. The protein must still come out unchanged.
    const gene = 'ATGTGGTGGTAA';
    const result = optimizeCoding(gene, { usage, maxRun: 1 });
    expect(translate(result.seq)).toBe(translate(gene));
    expect(result.warnings.join(' ')).toMatch(/No codon for W/);
  });

  it('reports the GC before and after', () => {
    const gene = 'ATGGCGTTGCGTAAGGGATGCCATTGGTAA';
    const result = optimizeCoding(gene, { usage });
    expect(result.gcBefore).toBeGreaterThan(0);
    expect(result.gcAfter).toBeGreaterThan(0);
  });

  it('leaves a trailing part-codon alone and says so', () => {
    const result = optimizeCoding('ATGGCGTTGCG', { usage });
    expect(result.seq.endsWith('CG')).toBe(true);
    expect(result.warnings.join(' ')).toMatch(/not a whole number of codons/);
  });

  it('does nothing when the reference table is empty', () => {
    const empty = parseCodonTable('nothing here');
    const result = optimizeCoding('ATGGCGTAA', { usage: empty });
    expect(result.seq).toBe('ATGGCGTAA');
    expect(result.warnings.join(' ')).toMatch(/no codons in it/);
  });
});
