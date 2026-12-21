import { describe, expect, it } from 'vitest';
import {
  type Guide,
  NUCLEASES,
  describeGuide,
  findGuides,
  findOffTargets,
  scoreSpacer,
  seedOf,
} from '../crispr';
import { reverseComplement, subsequence } from '../sequence';
import type { DnaSequence } from '../types';

const SpCas9 = NUCLEASES[0]!;
const Cas12a = NUCLEASES[2]!;

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function randomSeq(length: number, seed = 5): string {
  const random = mulberry32(seed);
  let out = '';
  for (let i = 0; i < length; i++) out += 'ACGT'[Math.floor(random() * 4)];
  return out;
}

function doc(seq: string, topology: 'circular' | 'linear' = 'circular', id = 'p', name = 'plasmid'): DnaSequence {
  return { id, name, seq, topology, features: [], primers: [], history: [] };
}

/** The protospacer as it reads on the strand the guide works from. */
function protospacerOf(d: DnaSequence, guide: Guide): string {
  const top = subsequence(d, guide.start, guide.end);
  return guide.strand === 1 ? top : reverseComplement(top);
}

describe('finding guides', () => {
  const seq = randomSeq(600, 17);
  const d = doc(seq);

  it('returns spacers that really are in the sequence, with their PAM', () => {
    const guides = findGuides(d, { limit: 25 });
    expect(guides.length).toBe(25);
    for (const guide of guides) {
      expect(guide.spacer).toHaveLength(20);
      expect(protospacerOf(d, guide)).toBe(guide.spacer);
      expect(guide.pam).toMatch(/^[ACGT]GG$/);
    }
  });

  it('places the PAM right after the protospacer on the strand the guide uses', () => {
    for (const guide of findGuides(d, { limit: 40 })) {
      const after = guide.strand === 1
        ? subsequence(d, guide.end, guide.end + 3)
        : reverseComplement(subsequence(d, guide.start - 3, guide.start));
      expect(after).toBe(guide.pam);
    }
  });

  it('finds guides on both strands', () => {
    const guides = findGuides(d);
    expect(guides.some((g) => g.strand === 1)).toBe(true);
    expect(guides.some((g) => g.strand === -1)).toBe(true);
  });

  it('cuts three bases in from the PAM', () => {
    for (const guide of findGuides(d, { limit: 20 })) {
      const expected = guide.strand === 1 ? guide.end - 3 : guide.start + 3;
      expect(guide.cutSite).toBe(((expected % 600) + 600) % 600);
    }
  });

  it('keeps only guides that cut inside the region asked for', () => {
    const guides = findGuides(d, { from: 200, to: 300 });
    expect(guides.length).toBeGreaterThan(0);
    for (const guide of guides) {
      expect(guide.cutSite).toBeGreaterThanOrEqual(200);
      expect(guide.cutSite).toBeLessThan(300);
    }
  });

  it('finds a guide that runs across the origin of a circular plasmid', () => {
    const guides = findGuides(d);
    expect(guides.some((g) => g.end > 600)).toBe(true);
  });

  it('does not run a linear sequence round its end', () => {
    const linear = doc(seq, 'linear');
    for (const guide of findGuides(linear)) {
      expect(guide.end).toBeLessThanOrEqual(600);
      expect(guide.start).toBeGreaterThanOrEqual(0);
    }
  });

  it('puts the best guides first', () => {
    const guides = findGuides(d);
    for (let i = 1; i < guides.length; i++) {
      expect((guides[i - 1] as Guide).score).toBeGreaterThanOrEqual((guides[i] as Guide).score);
    }
  });

  it('reads a PAM that comes before the protospacer, as Cas12a does', () => {
    const d2 = doc(randomSeq(1200, 29));
    const guides = findGuides(d2, { nuclease: Cas12a, limit: 20 });
    expect(guides.length).toBeGreaterThan(0);
    for (const guide of guides) {
      expect(guide.spacer).toHaveLength(23);
      expect(protospacerOf(d2, guide)).toBe(guide.spacer);
      expect(guide.pam).toMatch(/^TTT[ACG]$/);
      const before = guide.strand === 1
        ? subsequence(d2, guide.start - 4, guide.start)
        : reverseComplement(subsequence(d2, guide.end, guide.end + 4));
      expect(before).toBe(guide.pam);
      // Cas12a cuts away from the PAM, not next to it.
      const expected = guide.strand === 1 ? guide.start + 18 : guide.end - 18;
      expect(guide.cutSite).toBe(((expected % 1200) + 1200) % 1200);
    }
  });
});

describe('scoring a spacer', () => {
  it('marks down a run of Ts, which stops transcription early', () => {
    const good = 'GACCTGACCGTAGCATGACG';
    const bad = 'GACCTGACCTTTTGCATGACG'.slice(0, 20);
    expect(scoreSpacer(bad, SpCas9).score).toBeLessThan(scoreSpacer(good, SpCas9).score);
    expect(scoreSpacer(bad, SpCas9).warnings.join(' ')).toMatch(/U6 promoter/);
  });

  it('marks down a spacer that is almost all A and T', () => {
    const result = scoreSpacer('ATATATTAATATAATTATAG', SpCas9);
    expect(result.score).toBeLessThan(70);
    expect(result.warnings.join(' ')).toMatch(/GC content/);
  });

  it('marks down a long run of one base', () => {
    const result = scoreSpacer('GACCGAAAAAACGTAGCTGG', SpCas9);
    expect(result.warnings.join(' ')).toMatch(/run of 6/);
  });

  it('prefers a G next to the PAM over a C', () => {
    const withG = scoreSpacer('GACCTGACCGTAGCATGACG', SpCas9).score;
    const withC = scoreSpacer('GACCTGACCGTAGCATGACC', SpCas9).score;
    expect(withG).toBeGreaterThan(withC);
  });

  it('keeps the score between 0 and 100', () => {
    for (const spacer of ['TTTTTTTTTTTTTTTTTTTT', 'GCGCGCGCGCGCGCGCGCGC', 'GACCTGACCGTAGCATGACG']) {
      const { score } = scoreSpacer(spacer, SpCas9);
      expect(score).toBeGreaterThanOrEqual(0);
      expect(score).toBeLessThanOrEqual(100);
    }
  });

  it('takes the seed from the PAM end, whichever end that is', () => {
    const spacer = 'AAAAAAAAAAAACCCCCCCC';
    expect(seedOf(spacer, SpCas9)).toBe('AAAACCCCCCCC');
    expect(seedOf(spacer, Cas12a)).toBe('AAAAAAAA');
  });
});

describe('off-target search', () => {
  it('finds the guide nowhere else when the sequence is random', () => {
    const d = doc(randomSeq(900, 41));
    const guides = findGuides(d, { limit: 5 });
    const scored = findOffTargets(guides, [d], SpCas9, 3, d.id);
    for (const guide of scored) {
      expect(guide.offTargets.filter((o) => o.mismatches <= 1)).toEqual([]);
      expect(guide.specificity).toBeGreaterThan(80);
    }
  });

  it('finds a repeated site and says the guide is not specific', () => {
    const block = `${randomSeq(120, 43)}`;
    // The same stretch twice, so every guide in it has an exact twin.
    const d = doc(`${block}${randomSeq(200, 44)}${block}${randomSeq(200, 45)}`);
    const guides = findGuides(d, { from: 0, to: 100 });
    const scored = findOffTargets(guides, [d], SpCas9, 3, d.id);
    const repeated = scored.filter((g) => g.offTargets.some((o) => o.mismatches === 0));
    expect(repeated.length).toBeGreaterThan(0);
    for (const guide of repeated) expect(guide.specificity).toBe(0);
  });

  it('counts a mismatch in the seed as less dangerous than one far from the PAM', () => {
    const base = randomSeq(400, 47);
    const guides = findGuides(doc(base), { limit: 1 });
    const guide = guides[0] as Guide;
    const far = `${guide.spacer[0] === 'A' ? 'C' : 'A'}${guide.spacer.slice(1)}`;
    const seedChanged = `${guide.spacer.slice(0, 19)}${guide.spacer[19] === 'A' ? 'C' : 'A'}`;
    const withFar = doc(`${base}GGGG${far}${guide.pam}GGGG`, 'linear', 'q', 'far');
    const withSeed = doc(`${base}GGGG${seedChanged}${guide.pam}GGGG`, 'linear', 'q', 'seed');
    const farScore = (findOffTargets([guide], [withFar], SpCas9, 3, 'nowhere')[0] as { specificity: number }).specificity;
    const seedScore = (findOffTargets([guide], [withSeed], SpCas9, 3, 'nowhere')[0] as { specificity: number }).specificity;
    expect(seedScore).toBeGreaterThan(farScore);
  });

  it('searches the other sequences that are open, and names them', () => {
    const d = doc(randomSeq(500, 51));
    const guide = findGuides(d, { limit: 1 })[0] as Guide;
    const other = doc(`AAAA${guide.spacer}${guide.pam}AAAA`, 'linear', 'other', 'another plasmid');
    const scored = findOffTargets([guide], [d, other], SpCas9, 3, d.id);
    const hits = (scored[0] as { offTargets: Array<{ documentName: string }> }).offTargets;
    expect(hits.some((o) => o.documentName === 'another plasmid')).toBe(true);
  });

  it('does not count the guide against its own site', () => {
    const d = doc(randomSeq(500, 53));
    const guide = findGuides(d, { limit: 1 })[0] as Guide;
    const scored = findOffTargets([guide], [d], SpCas9, 3, d.id);
    expect((scored[0] as { offTargets: unknown[] }).offTargets.length).toBe(0);
    expect((scored[0] as { specificity: number }).specificity).toBe(100);
  });

  it('describes a guide in a sentence', () => {
    const d = doc(randomSeq(500, 57));
    const guide = findGuides(d, { limit: 1 })[0] as Guide;
    const scored = findOffTargets([guide], [d], SpCas9, 3, d.id)[0];
    expect(scored).toBeDefined();
    if (!scored) return;
    expect(describeGuide(scored)).toMatch(/strand, cuts in front of base \d+, \d+% GC, SpCas9 PAM/);
    expect(describeGuide(scored)).toMatch(/nothing else like it/);
  });
});
