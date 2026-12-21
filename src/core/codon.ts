/**
 * Codon optimisation.
 *
 * Optimising a gene means rewriting its codons, without changing the protein,
 * so that the host translates it well. That needs a table of how often the
 * host uses each codon. No such table is shipped with the app: published
 * tables are counts over somebody's sequence set, and inventing numbers from
 * memory would be worse than useless. Instead the usage is measured from
 * sequences you have open, or read from a table you paste in.
 */

import { type Enzyme, findCutSites } from './enzymes';
import { gcContent } from './sequence';
import type { DnaSequence } from './types';

/** The standard genetic code. */
export const GENETIC_CODE: Record<string, string> = (() => {
  const bases = 'TCAG';
  const aminoAcids = 'FFLLSSSSYY**CC*WLLLLPPPPHHQQRRRRIIIMTTTTNNKKSSRRVVVVAAAADDEEGGGG';
  const table: Record<string, string> = {};
  let i = 0;
  for (const first of bases) {
    for (const second of bases) {
      for (const third of bases) {
        table[`${first}${second}${third}`] = aminoAcids[i] as string;
        i++;
      }
    }
  }
  return table;
})();

export const SYNONYMS: Record<string, string[]> = (() => {
  const out: Record<string, string[]> = {};
  for (const [codon, aa] of Object.entries(GENETIC_CODE)) {
    (out[aa] ??= []).push(codon);
  }
  return out;
})();

export interface CodonUsage {
  /** Counts per codon. Codons never seen are absent. */
  counts: Record<string, number>;
  totalCodons: number;
  /** Where these numbers came from, shown to the user. */
  source: string;
}

export function codonsOf(seq: string): string[] {
  const out: string[] = [];
  for (let i = 0; i + 3 <= seq.length; i += 3) out.push(seq.slice(i, i + 3));
  return out;
}

/**
 * Count codons in the coding regions of these sequences. Features of type
 * CDS are used when there are any, since the rest of a plasmid is not coding
 * and would skew the counts; otherwise the whole sequence is read in frame.
 */
export function usageFromSequences(documents: DnaSequence[], source?: string): CodonUsage {
  const counts: Record<string, number> = {};
  let total = 0;
  let regions = 0;

  const add = (seq: string): void => {
    for (const codon of codonsOf(seq)) {
      if (!(codon in GENETIC_CODE)) continue;
      counts[codon] = (counts[codon] ?? 0) + 1;
      total++;
    }
  };

  for (const doc of documents) {
    const coding = doc.features.filter((f) => f.type === 'CDS');
    if (coding.length === 0) {
      add(doc.seq);
      regions++;
      continue;
    }
    for (const feature of coding) {
      const slice = doc.seq.slice(Math.max(0, feature.start), Math.min(doc.seq.length, feature.end));
      add(feature.strand === 1 ? slice : reverseCoding(slice));
      regions++;
    }
  }

  return {
    counts,
    totalCodons: total,
    source: source ?? `${regions} coding region${regions === 1 ? '' : 's'} in ${documents.length} sequence${documents.length === 1 ? '' : 's'}`,
  };
}

function reverseCoding(seq: string): string {
  const complement: Record<string, string> = { A: 'T', T: 'A', G: 'C', C: 'G' };
  let out = '';
  for (let i = seq.length - 1; i >= 0; i--) out += complement[seq[i] as string] ?? 'N';
  return out;
}

/**
 * Read a pasted codon usage table. Each line gives a codon and a number: a
 * frequency, a count, or occurrences per thousand. Only the ratios within
 * each amino acid matter, so any of the three works. U is read as T, and
 * anything that is not a codon and a number is skipped.
 */
export function parseCodonTable(text: string, source = 'pasted table'): CodonUsage {
  const counts: Record<string, number> = {};
  let total = 0;
  const pattern = /\b([ACGTU]{3})\b[^0-9.\-]*([0-9]*\.?[0-9]+)/gi;
  let match = pattern.exec(text);
  while (match !== null) {
    const codon = (match[1] as string).toUpperCase().replace(/U/g, 'T');
    const value = Number(match[2]);
    if (codon in GENETIC_CODE && Number.isFinite(value) && value >= 0) {
      counts[codon] = (counts[codon] ?? 0) + value;
      total += value;
    }
    match = pattern.exec(text);
  }
  return { counts, totalCodons: total, source };
}

/**
 * How good each codon is for its amino acid, from 0 to 1: its frequency
 * divided by the frequency of the commonest codon for the same amino acid.
 * This is the w of the Codon Adaptation Index (Sharp and Li, 1987).
 */
export function relativeAdaptiveness(usage: CodonUsage): Record<string, number> {
  const out: Record<string, number> = {};
  for (const family of Object.values(SYNONYMS)) {
    let best = 0;
    for (const codon of family) best = Math.max(best, usage.counts[codon] ?? 0);
    for (const codon of family) {
      out[codon] = best === 0 ? 0 : (usage.counts[codon] ?? 0) / best;
    }
  }
  return out;
}

/**
 * Codon Adaptation Index: the geometric mean of the relative adaptiveness of
 * every codon in the gene. 1 means the gene uses the host's favourite codon
 * everywhere. Codons the reference never used are left out rather than
 * treated as zero, which would take the whole index to zero.
 */
export function cai(seq: string, usage: CodonUsage): number {
  const weights = relativeAdaptiveness(usage);
  let sum = 0;
  let counted = 0;
  for (const codon of codonsOf(seq)) {
    const aa = GENETIC_CODE[codon];
    if (aa === undefined || aa === '*') continue;
    if ((SYNONYMS[aa] ?? []).length < 2) continue; // Met and Trp have no choice.
    const w = weights[codon] ?? 0;
    if (w <= 0) continue;
    sum += Math.log(w);
    counted++;
  }
  return counted === 0 ? 0 : Math.exp(sum / counted);
}

export interface OptimizeOptions {
  usage: CodonUsage;
  /** Enzymes whose sites the new sequence should not contain. */
  avoid?: Enzyme[];
  /** Break up runs of this many identical bases or longer. */
  maxRun?: number;
  /** Keep the GC of each window of 30 bases inside these bounds, if it can. */
  gcMin?: number;
  gcMax?: number;
}

export interface OptimizeResult {
  seq: string;
  protein: string;
  /** Codons that were rewritten. */
  changed: number;
  caiBefore: number;
  caiAfter: number;
  gcBefore: number;
  gcAfter: number;
  /** Sites that could not be avoided, and anything else worth saying. */
  warnings: string[];
}

function siteFreeTail(tail: string, avoid: Enzyme[]): boolean {
  if (avoid.length === 0) return true;
  const record: DnaSequence = {
    id: 'tmp', name: 'tmp', seq: tail, topology: 'linear', features: [], primers: [], history: [],
  };
  return findCutSites(record, avoid).length === 0;
}

/**
 * The longest run of one base near the end of `seq`. Adding a codon can
 * complete a run that finishes before the last base, so the whole junction is
 * checked, not only the final base.
 */
function longestRunAtEnd(seq: string, span: number): number {
  const tail = seq.slice(Math.max(0, seq.length - span));
  let best = 0;
  let run = 0;
  let previous = '';
  for (const base of tail) {
    run = base === previous ? run + 1 : 1;
    previous = base;
    if (run > best) best = run;
  }
  return best;
}

/**
 * Rewrite a coding sequence for the host the usage table came from. Codons
 * are chosen one at a time, best first, and a codon is passed over when it
 * would create a site to avoid, a long run of one base, or a stretch whose
 * GC is outside the bounds. The protein is never changed.
 */
export function optimizeCoding(seq: string, options: OptimizeOptions): OptimizeResult {
  const { usage, avoid = [], maxRun = 5, gcMin = 0.3, gcMax = 0.7 } = options;
  const weights = relativeAdaptiveness(usage);
  const warnings: string[] = [];
  const codons = codonsOf(seq);
  const protein = codons.map((c) => GENETIC_CODE[c] ?? 'X').join('');

  if (seq.length % 3 !== 0) {
    warnings.push(`The sequence is ${seq.length} bases, which is not a whole number of codons. The last ${seq.length % 3} were left alone.`);
  }
  if (usage.totalCodons === 0) {
    warnings.push('The reference has no codons in it, so nothing could be changed.');
    return {
      seq, protein, changed: 0, caiBefore: 0, caiAfter: 0,
      gcBefore: gcContent(seq), gcAfter: gcContent(seq), warnings,
    };
  }

  const longest = Math.max(...avoid.map((e) => e.site.length), 0);
  const legal = (prefix: string, codon: string): boolean => {
    const next = prefix + codon;
    const tail = next.slice(Math.max(0, next.length - (longest + 6)));
    if (!siteFreeTail(tail, avoid)) return false;
    if (longestRunAtEnd(next, maxRun + 4) > maxRun) return false;
    const window = next.slice(Math.max(0, next.length - 30));
    if (window.length === 30) {
      const gc = gcContent(window);
      if (gc < gcMin || gc > gcMax) return false;
    }
    return true;
  };

  // Codons for each position, best first. A choice that leaves the next
  // position with nothing legal is taken back, which plain greedy picking
  // cannot do: six lysines in a row, for instance, need AAG throughout.
  const families = codons.map((codon) => {
    const aa = GENETIC_CODE[codon];
    if (aa === undefined) return [codon];
    const family = (SYNONYMS[aa] ?? [codon])
      .filter((c) => (weights[c] ?? 0) > 0)
      .sort((a, b) => (weights[b] ?? 0) - (weights[a] ?? 0) || a.localeCompare(b));
    return family.length > 0 ? family : [codon];
  });

  const picks: string[] = [];
  const choice: number[] = new Array(codons.length).fill(0);
  const budget = 50 * codons.length + 2000;
  let steps = 0;
  let at = 0;

  while (at < codons.length && steps < budget) {
    steps++;
    const prefix = picks.slice(0, at).join('');
    const family = families[at] as string[];
    let found = -1;
    for (let k = choice[at] as number; k < family.length; k++) {
      if (legal(prefix, family[k] as string)) { found = k; break; }
    }
    if (found >= 0) {
      choice[at] = found;
      picks[at] = family[found] as string;
      at++;
      if (at < codons.length) choice[at] = 0;
      continue;
    }
    if (at === 0) break;
    choice[at] = 0;
    at--;
    choice[at] = (choice[at] as number) + 1;
  }

  if (at < codons.length) {
    // No arrangement satisfies every rule. Rather than give up on the whole
    // gene, go through once more keeping the original codon wherever nothing
    // legal is left, and say which positions those were.
    picks.length = 0;
    families.forEach((family, i) => {
      const prefix = picks.join('');
      const pick = family.find((candidate) => legal(prefix, candidate));
      const original = codons[i] as string;
      if (pick === undefined) {
        warnings.push(
          `No codon for ${GENETIC_CODE[original] ?? '?'} at position ${i + 1} met every rule, so it was left as ${original}.`,
        );
        picks.push(original);
      } else {
        picks.push(pick);
      }
    });
  }

  let out = picks.join('') + seq.slice(codons.length * 3);
  let changed = 0;
  codons.forEach((codon, i) => { if (picks[i] !== codon) changed++; });

  for (const enzyme of avoid) {
    const record: DnaSequence = { id: 'tmp', name: 'tmp', seq: out, topology: 'linear', features: [], primers: [], history: [] };
    const left = findCutSites(record, [enzyme]).length;
    if (left > 0) warnings.push(`${left} ${enzyme.name} site${left === 1 ? '' : 's'} could not be removed.`);
  }

  out = out.toUpperCase();
  return {
    seq: out,
    protein,
    changed,
    caiBefore: cai(seq, usage),
    caiAfter: cai(out, usage),
    gcBefore: gcContent(seq),
    gcAfter: gcContent(out),
    warnings: warnings.slice(0, 8),
  };
}

/** The codons the reference uses least, which are the ones worth replacing. */
export function rareCodons(seq: string, usage: CodonUsage, below = 0.2): Array<{ position: number; codon: string; aminoAcid: string; weight: number }> {
  const weights = relativeAdaptiveness(usage);
  const out: Array<{ position: number; codon: string; aminoAcid: string; weight: number }> = [];
  codonsOf(seq).forEach((codon, i) => {
    const aa = GENETIC_CODE[codon];
    if (aa === undefined || aa === '*') return;
    const w = weights[codon] ?? 0;
    if (w < below) out.push({ position: i, codon, aminoAcid: aa, weight: w });
  });
  return out;
}
