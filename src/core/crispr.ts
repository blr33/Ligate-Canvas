/**
 * CRISPR guide design.
 *
 * Two things matter when choosing a guide: whether the nuclease will cut well
 * at the place you want, and whether it will also cut somewhere you do not.
 * The first is judged here by a set of stated rules rather than by a trained
 * model, so that every point deducted can be explained. The second is judged
 * by searching the sequences you have open; there is no genome in the app, so
 * the app says plainly what it searched.
 */

import { IUPAC, gcContent, reverseComplement } from './sequence';
import type { DnaSequence, Strand } from './types';

export interface Nuclease {
  name: string;
  /** Protospacer adjacent motif, in IUPAC codes. */
  pam: string;
  /** Which end of the protospacer the PAM sits against. */
  pamSide: 3 | 5;
  spacerLength: number;
  /** Bases from the PAM-proximal end of the protospacer to the cut. */
  cutOffset: number;
  /** The PAM-proximal stretch where a mismatch is most disruptive. */
  seedLength: number;
  note: string;
}

export const NUCLEASES: Nuclease[] = [
  {
    name: 'SpCas9',
    pam: 'NGG',
    pamSide: 3,
    spacerLength: 20,
    cutOffset: 3,
    seedLength: 12,
    note: 'Streptococcus pyogenes Cas9. Blunt cut three bases from the PAM.',
  },
  {
    name: 'SaCas9',
    pam: 'NNGRRT',
    pamSide: 3,
    spacerLength: 21,
    cutOffset: 3,
    seedLength: 12,
    note: 'Staphylococcus aureus Cas9. Small enough for one AAV vector.',
  },
  {
    name: 'Cas12a (Cpf1)',
    pam: 'TTTV',
    pamSide: 5,
    spacerLength: 23,
    cutOffset: 18,
    seedLength: 8,
    note: 'The PAM comes first, and the cut is staggered, away from the PAM.',
  },
];

export interface Guide {
  id: string;
  /** The 20-odd bases you would order, 5' to 3'. */
  spacer: string;
  pam: string;
  strand: Strand;
  /** Protospacer start on the top strand, 0-based. */
  start: number;
  /** Protospacer end on the top strand, exclusive. */
  end: number;
  /** Top-strand position the nuclease cuts in front of. */
  cutSite: number;
  gc: number;
  /** 0 to 100, from the rules in `scoreSpacer`. */
  score: number;
  warnings: string[];
}

export interface GuideOptions {
  nuclease?: Nuclease;
  /** Search only this stretch of the sequence. */
  from?: number;
  to?: number;
  /** Keep only the best this many guides. */
  limit?: number;
}

function matchesIupac(code: string, base: string): boolean {
  const allowed = IUPAC[code];
  return allowed === undefined ? false : allowed.includes(base);
}

function matchesPam(seq: string, at: number, pam: string): boolean {
  if (at < 0 || at + pam.length > seq.length) return false;
  for (let i = 0; i < pam.length; i++) {
    if (!matchesIupac(pam[i] as string, seq[at + i] as string)) return false;
  }
  return true;
}

/** The PAM-proximal stretch, where a mismatch costs the most. */
export function seedOf(spacer: string, nuclease: Nuclease): string {
  return nuclease.pamSide === 3
    ? spacer.slice(spacer.length - nuclease.seedLength)
    : spacer.slice(0, nuclease.seedLength);
}

function longestRun(seq: string): number {
  let best = 0;
  let run = 0;
  let previous = '';
  for (const base of seq) {
    run = base === previous ? run + 1 : 1;
    previous = base;
    if (run > best) best = run;
  }
  return best;
}

/** True when the spacer's own ends pair with one another enough to fold back. */
function foldsBack(spacer: string, length = 6): boolean {
  const head = spacer.slice(0, length);
  return spacer.slice(length).includes(reverseComplement(head));
}

export interface SpacerScore {
  score: number;
  warnings: string[];
}

/**
 * Score a spacer from 0 to 100 by stated rules. This is not one of the
 * published trained models; it is a transparent set of the rules those models
 * and common practice agree on, so that a low score can be explained.
 */
export function scoreSpacer(spacer: string, nuclease: Nuclease): SpacerScore {
  const warnings: string[] = [];
  let score = 100;

  const gc = gcContent(spacer) * 100;
  if (gc < 40 || gc > 70) {
    const outside = gc < 40 ? 40 - gc : gc - 70;
    score -= Math.min(30, outside * 1.2);
    warnings.push(`GC content is ${gc.toFixed(0)}%, outside the 40 to 70% that works best.`);
  }

  if (/T{4}/.test(spacer)) {
    score -= 40;
    warnings.push('A run of four or more Ts ends transcription from a U6 promoter early.');
  }

  const run = longestRun(spacer);
  if (run >= 5) {
    score -= 15;
    warnings.push(`A run of ${run} identical bases makes the guide harder to synthesise and less specific.`);
  }

  const seed = seedOf(spacer, nuclease);
  const seedGc = gcContent(seed) * 100;
  if (seedGc < 25) {
    score -= 10;
    warnings.push('The seed next to the PAM is AT-rich, which weakens binding.');
  }

  if (nuclease.pamSide === 3) {
    const last = spacer[spacer.length - 1];
    if (last === 'G') score += 5;
    if (last === 'C') score -= 5;
  }

  if (foldsBack(spacer)) {
    score -= 10;
    warnings.push('The spacer can fold back on itself, which can stop the guide loading.');
  }

  if (/[^ACGT]/.test(spacer)) {
    score -= 25;
    warnings.push('The spacer contains an ambiguous base.');
  }

  return { score: Math.max(0, Math.min(100, Math.round(score))), warnings };
}

/** Every protospacer on either strand, in top-strand coordinates. */
function sites(doc: DnaSequence, nuclease: Nuclease): Array<{ start: number; end: number; strand: Strand; spacer: string; pam: string }> {
  const n = doc.seq.length;
  const span = nuclease.spacerLength + nuclease.pam.length;
  if (n < span) return [];
  const search = doc.topology === 'circular' ? doc.seq + doc.seq.slice(0, span - 1) : doc.seq;
  const out: Array<{ start: number; end: number; strand: Strand; spacer: string; pam: string }> = [];

  for (let i = 0; i + span <= search.length; i++) {
    const block = search.slice(i, i + span);
    // Top strand: the PAM is either after the protospacer or before it.
    const pamAt = nuclease.pamSide === 3 ? nuclease.spacerLength : 0;
    if (matchesPam(block, pamAt, nuclease.pam)) {
      const spacerAt = nuclease.pamSide === 3 ? 0 : nuclease.pam.length;
      const start = (i + spacerAt) % n;
      out.push({
        start,
        end: start + nuclease.spacerLength,
        strand: 1,
        spacer: block.slice(spacerAt, spacerAt + nuclease.spacerLength),
        pam: block.slice(pamAt, pamAt + nuclease.pam.length),
      });
    }
    // Bottom strand: read the same block the other way round.
    const flipped = reverseComplement(block);
    if (matchesPam(flipped, pamAt, nuclease.pam)) {
      const spacerAt = nuclease.pamSide === 3 ? 0 : nuclease.pam.length;
      // The spacer's 5' end is at the far end of the block on the top strand.
      const topStart = (i + (span - spacerAt - nuclease.spacerLength)) % n;
      out.push({
        start: topStart,
        end: topStart + nuclease.spacerLength,
        strand: -1,
        spacer: flipped.slice(spacerAt, spacerAt + nuclease.spacerLength),
        pam: flipped.slice(pamAt, pamAt + nuclease.pam.length),
      });
    }
  }
  return out;
}

function cutSiteOf(start: number, end: number, strand: Strand, nuclease: Nuclease): number {
  if (nuclease.pamSide === 3) return strand === 1 ? end - nuclease.cutOffset : start + nuclease.cutOffset;
  return strand === 1 ? start + nuclease.cutOffset : end - nuclease.cutOffset;
}

/** Find guides, best first. */
export function findGuides(doc: DnaSequence, options: GuideOptions = {}): Guide[] {
  const nuclease = options.nuclease ?? (NUCLEASES[0] as Nuclease);
  const n = doc.seq.length;
  const from = options.from ?? 0;
  const to = options.to ?? n;
  const guides: Guide[] = [];

  for (const site of sites(doc, nuclease)) {
    // A guide counts as being in the region when its cut falls inside it.
    const cutSite = cutSiteOf(site.start, site.end, site.strand, nuclease);
    const cut = ((cutSite % n) + n) % n;
    if (cut < from || cut >= to) continue;
    const { score, warnings } = scoreSpacer(site.spacer, nuclease);
    guides.push({
      id: `guide-${site.strand === 1 ? 'f' : 'r'}-${site.start}`,
      spacer: site.spacer,
      pam: site.pam,
      strand: site.strand,
      start: site.start,
      end: site.end,
      cutSite: cut,
      gc: gcContent(site.spacer),
      score,
      warnings,
    });
  }

  guides.sort((a, b) => b.score - a.score || a.cutSite - b.cutSite || a.strand - b.strand);
  return options.limit === undefined ? guides : guides.slice(0, options.limit);
}

export interface OffTarget {
  documentId: string;
  documentName: string;
  start: number;
  strand: Strand;
  mismatches: number;
  /** Mismatches inside the PAM-proximal seed, which matter most. */
  seedMismatches: number;
}

export interface GuideWithRisk extends Guide {
  offTargets: OffTarget[];
  /** 0 to 100. 100 means nothing else in the searched sequences looks like it. */
  specificity: number;
}

/**
 * The chance that a site with this many mismatches is still cut. A mismatch
 * in the seed next to the PAM is far more disruptive than one at the far end,
 * which is what these two factors say.
 */
function risk(mismatches: number, seedMismatches: number): number {
  if (mismatches === 0) return 1;
  return 0.3 ** (mismatches - seedMismatches) * 0.05 ** seedMismatches;
}

function countMismatches(a: string, b: string, seedFrom: number, seedTo: number, cap: number): { total: number; seed: number } | undefined {
  let total = 0;
  let seed = 0;
  for (let i = 0; i < a.length; i++) {
    if (a[i] === b[i]) continue;
    total++;
    if (i >= seedFrom && i < seedTo) seed++;
    if (total > cap) return undefined;
  }
  return { total, seed };
}

/**
 * Look for other places the same guide could cut. Only the sequences passed
 * in are searched: this is the plasmid and whatever else is open, not a
 * genome, and the interface says so.
 */
export function findOffTargets(
  guides: Guide[],
  documents: DnaSequence[],
  nuclease: Nuclease = NUCLEASES[0] as Nuclease,
  maxMismatches = 3,
  /** The document the guides were designed against, whose own site is not an off-target. */
  homeId?: string,
): GuideWithRisk[] {
  const all = documents.flatMap((doc) =>
    sites(doc, nuclease).map((site) => ({ ...site, documentId: doc.id, documentName: doc.name })),
  );
  const seedFrom = nuclease.pamSide === 3 ? nuclease.spacerLength - nuclease.seedLength : 0;
  const seedTo = nuclease.pamSide === 3 ? nuclease.spacerLength : nuclease.seedLength;

  return guides.map((guide) => {
    const offTargets: OffTarget[] = [];
    for (const site of all) {
      // The guide's own site is not an off-target.
      const home = site.documentId === (homeId ?? documents[0]?.id)
        && site.start === guide.start
        && site.strand === guide.strand;
      if (home) continue;
      const counted = countMismatches(guide.spacer, site.spacer, seedFrom, seedTo, maxMismatches);
      if (!counted) continue;
      offTargets.push({
        documentId: site.documentId,
        documentName: site.documentName,
        start: site.start,
        strand: site.strand,
        mismatches: counted.total,
        seedMismatches: counted.seed,
      });
    }
    offTargets.sort((a, b) => a.mismatches - b.mismatches || a.seedMismatches - b.seedMismatches);
    let keep = 1;
    for (const off of offTargets) keep *= 1 - risk(off.mismatches, off.seedMismatches);
    return { ...guide, offTargets, specificity: Math.round(keep * 100) };
  });
}

/** One line of plain English about a guide. */
export function describeGuide(guide: GuideWithRisk | Guide, nuclease: Nuclease = NUCLEASES[0] as Nuclease): string {
  const strand = guide.strand === 1 ? 'top strand' : 'bottom strand';
  const parts = [
    `${strand}, cuts in front of base ${guide.cutSite + 1}`,
    `${(guide.gc * 100).toFixed(0)}% GC`,
    `${nuclease.name} PAM ${guide.pam}`,
  ];
  if ('offTargets' in guide) {
    const close = guide.offTargets.filter((o) => o.seedMismatches === 0).length;
    parts.push(
      guide.offTargets.length === 0
        ? 'nothing else like it in the open sequences'
        : `${guide.offTargets.length} other site${guide.offTargets.length === 1 ? '' : 's'}${close > 0 ? `, ${close} with an intact seed` : ''}`,
    );
  }
  return parts.join(', ');
}
