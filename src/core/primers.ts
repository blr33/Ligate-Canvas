import type { DnaSequence, Primer, Strand } from './types';
import { gcContent, newId, normalizeSeq, reverseComplement, subsequence } from './sequence';

export interface PrimerBinding {
  primerId: string;
  /** Where the part that matches the template sits, 0-based, end exclusive. */
  start: number;
  end: number;
  strand: Strand;
  /** Number of 3'-most bases that match the template exactly. */
  matchLength: number;
  /** Bases of the 5' tail that lie over the template but do not match it. */
  mismatches: number;
  /** Bases of the 5' tail that hang off the end of a linear template. */
  overhang: number;
  /** The 5' tail, written 5' to 3' as the primer is. */
  tail: string;
  /** Template positions where the tail lies over the template but differs. */
  mismatchPositions: number[];
  /** Where the part of the tail that lies against the template sits, if any. */
  tailStart: number;
  tailEnd: number;
}

export interface TmOptions {
  /** Primer concentration in nanomolar. */
  primerNM?: number;
  /** Monovalent salt concentration in millimolar. */
  saltMM?: number;
}

/**
 * Melting temperature by nearest-neighbour thermodynamics
 * (SantaLucia 1998, unified parameters), with a salt correction.
 * Returns degrees Celsius.
 */
export function meltingTemp(seqRaw: string, opts: TmOptions = {}): number {
  const seq = normalizeSeq(seqRaw);
  if (seq.length < 2) return 0;
  const primerNM = opts.primerNM ?? 500;
  const saltMM = opts.saltMM ?? 50;

  // enthalpy (kcal/mol), entropy (cal/mol/K)
  const NN: Record<string, [number, number]> = {
    AA: [-7.9, -22.2], AT: [-7.2, -20.4], TA: [-7.2, -21.3], CA: [-8.5, -22.7],
    GT: [-8.4, -22.4], CT: [-7.8, -21.0], GA: [-8.2, -22.2], CG: [-10.6, -27.2],
    GC: [-9.8, -24.4], GG: [-8.0, -19.9],
  };
  const pair = (a: string, b: string): [number, number] => {
    const direct = NN[a + b];
    if (direct) return direct;
    const flipped = NN[reverseComplement(a + b)];
    return flipped ?? [0, 0];
  };

  let dH = 0;
  let dS = 0;
  for (let i = 0; i + 1 < seq.length; i++) {
    const [h, s] = pair(seq[i] as string, seq[i + 1] as string);
    dH += h;
    dS += s;
  }
  // Initiation terms depend on whether each end is a G/C or an A/T pair.
  const init = (base: string): [number, number] =>
    base === 'G' || base === 'C' ? [0.1, -2.8] : [2.3, 4.1];
  const [h5, s5] = init(seq[0] as string);
  const [h3, s3] = init(seq[seq.length - 1] as string);
  dH += h5 + h3;
  dS += s5 + s3;

  const R = 1.987; // cal/(mol K)
  const ct = (primerNM * 1e-9) / 4; // non-self-complementary primer
  const tm = (dH * 1000) / (dS + R * Math.log(ct)) - 273.15;

  // Salt correction (Owczarzy 2004), using the fraction of G and C bases.
  const naM = saltMM / 1000;
  const fgc = gcContent(seq);
  const corrected = 1 / (1 / (tm + 273.15) + ((4.29 * fgc - 3.95) * 1e-5 * Math.log(naM) + 9.4e-6 * Math.log(naM) ** 2));
  return corrected - 273.15;
}

export function makePrimer(name: string, sequence: string): Primer {
  return { id: newId('primer'), name, sequence: normalizeSeq(sequence) };
}

/**
 * Where each primer binds the template. A primer is treated as binding when its
 * 3' end matches exactly over at least `minMatch` bases, which is how a primer
 * with a non-annealing 5' tail (an added restriction site, for instance) works.
 */
export function findBindings(s: DnaSequence, primers: Primer[], minMatch = 14): PrimerBinding[] {
  const out: PrimerBinding[] = [];
  const template = s.topology === 'circular' ? s.seq + s.seq : s.seq;
  const n = s.seq.length;

  for (const p of primers) {
    const seq = normalizeSeq(p.sequence);
    if (seq.length < minMatch) continue;

    for (const strand of [1, -1] as Strand[]) {
      // The 3' end of the primer is what must match the template.
      const probe = strand === 1 ? seq : reverseComplement(seq);
      for (let take = seq.length; take >= minMatch; take--) {
        const frag = strand === 1 ? probe.slice(seq.length - take) : probe.slice(0, take);
        let from = 0;
        let idx = template.indexOf(frag, from);
        let found = false;
        while (idx !== -1 && idx < n) {
          const tail = strand === 1 ? seq.slice(0, seq.length - take) : seq.slice(0, seq.length - take);
          out.push({
            primerId: p.id,
            start: idx % n,
            end: (idx + take) % n || n,
            strand,
            matchLength: take,
            tail,
            ...compareTail(s, tail, idx, take, strand),
          });
          found = true;
          from = idx + 1;
          idx = template.indexOf(frag, from);
        }
        if (found) break; // longest exact match wins
      }
    }
  }
  return out;
}

/**
 * How the 5' tail of a primer sits against the template. A tail is often added on
 * purpose, to carry a restriction site or an overlap for assembly, so the bases
 * that differ are counted and reported rather than treated as a failure to bind.
 * On a linear template a tail that runs off the end does not mismatch: it simply
 * has nothing to lie against.
 */
function compareTail(
  s: DnaSequence,
  tail: string,
  matchIndex: number,
  take: number,
  strand: Strand,
): { mismatches: number; overhang: number; mismatchPositions: number[]; tailStart: number; tailEnd: number } {
  const n = s.seq.length;
  const bare = {
    mismatches: 0,
    overhang: 0,
    mismatchPositions: [],
    tailStart: strand === 1 ? matchIndex % n : (matchIndex + take) % n,
    tailEnd: strand === 1 ? matchIndex % n : (matchIndex + take) % n,
  };
  if (tail.length === 0) return bare;

  // The tail lies 5' of the match, which is to the left on the forward strand and
  // to the right on the reverse strand. Read it in the same direction as the primer.
  const against: string[] = [];
  const positions: number[] = [];
  let overhang = 0;
  for (let k = tail.length; k >= 1; k--) {
    const at = strand === 1 ? matchIndex - k : matchIndex + take + (k - 1);
    if (s.topology === 'linear' && (at < 0 || at >= n)) {
      overhang += 1;
      continue;
    }
    const position = ((at % n) + n) % n;
    const base = s.seq[position] as string;
    against.push(strand === 1 ? base : complementBase(base));
    positions.push(position);
  }

  const comparable = tail.slice(overhang);
  let mismatches = 0;
  const mismatchPositions: number[] = [];
  for (let k = 0; k < comparable.length; k++) {
    if (comparable[k] === against[k]) continue;
    mismatches += 1;
    const at = positions[k];
    if (at !== undefined) mismatchPositions.push(at);
  }

  // Where the comparable part of the tail lies on the template, as a span.
  const lying = comparable.length;
  const tailStart = strand === 1 ? ((matchIndex - lying) % n + n) % n : (matchIndex + take) % n;
  const tailEnd = strand === 1 ? matchIndex % n : (matchIndex + take + lying) % n;
  return { mismatches, overhang, mismatchPositions, tailStart, tailEnd };
}

const COMPLEMENT_BASE: Record<string, string> = { A: 'T', T: 'A', G: 'C', C: 'G', N: 'N' };
const complementBase = (base: string) => COMPLEMENT_BASE[base] ?? reverseComplement(base);

export interface PrimerCandidate {
  sequence: string;
  /** Where the primer anneals on the template, 0-based, end exclusive. */
  start: number;
  end: number;
  strand: Strand;
  tm: number;
  /** Fraction of G and C bases, 0 to 1. */
  gc: number;
  length: number;
}

export interface PrimerPair {
  forward: PrimerCandidate;
  reverse: PrimerCandidate;
  productStart: number;
  productEnd: number;
  productLength: number;
  /** Plain-language notes about anything less than ideal. */
  warnings: string[];
}

export interface DesignOptions {
  /** Melting temperature to aim for, in degrees Celsius. */
  targetTm?: number;
  minLength?: number;
  maxLength?: number;
  tm?: TmOptions;
}

const DEFAULTS = { targetTm: 60, minLength: 18, maxLength: 30 };

/** Four or more of the same base in a row is hard to synthesise and can mis-prime. */
function longestRun(seq: string): number {
  let best = 1;
  let run = 1;
  for (let i = 1; i < seq.length; i++) {
    run = seq[i] === seq[i - 1] ? run + 1 : 1;
    if (run > best) best = run;
  }
  return seq.length === 0 ? 0 : best;
}

/** How far a candidate is from an ideal primer. Lower is better. */
function penalty(seq: string, tm: number, targetTm: number): number {
  const gc = gcContent(seq);
  const last = seq[seq.length - 1] ?? '';
  let score = Math.abs(tm - targetTm);
  // A G or C at the 3' end ("GC clamp") makes the last base bind firmly.
  if (last !== 'G' && last !== 'C') score += 2;
  // More than three G or C in the last five bases can make the end too sticky.
  const tail = seq.slice(-5);
  if ([...tail].filter((b) => b === 'G' || b === 'C').length > 3) score += 1;
  if (gc < 0.4) score += (0.4 - gc) * 25;
  if (gc > 0.6) score += (gc - 0.6) * 25;
  if (longestRun(seq) >= 4) score += 2;
  return score;
}

function candidates(s: DnaSequence, anchor: number, strand: Strand, opts: Required<Pick<DesignOptions, 'minLength' | 'maxLength' | 'targetTm'>>, tmOpts: TmOptions) {
  const out: Array<{ cand: PrimerCandidate; penalty: number }> = [];
  for (let length = opts.minLength; length <= opts.maxLength; length++) {
    // Forward: anneals from the anchor onwards. Reverse: ends at the anchor,
    // so it is the reverse complement of the bases just before it.
    const start = strand === 1 ? anchor : anchor - length;
    const region = subsequence(s, start, start + length);
    if (region.length < length) continue;
    if (/[^ACGT]/.test(region)) continue; // ambiguous bases make the Tm meaningless
    const sequence = strand === 1 ? region : reverseComplement(region);
    const tm = meltingTemp(sequence, tmOpts);
    out.push({
      cand: {
        sequence,
        start: ((start % s.seq.length) + s.seq.length) % s.seq.length,
        end: (((start + length) % s.seq.length) + s.seq.length) % s.seq.length || s.seq.length,
        strand,
        tm,
        gc: gcContent(sequence),
        length,
      },
      penalty: penalty(sequence, tm, opts.targetTm),
    });
  }
  return out;
}

/**
 * Design a primer pair that amplifies bases `start` to `end` of a sequence.
 * The forward primer starts at `start`; the reverse primer ends at `end`, so the
 * product is exactly the chosen region. Candidate lengths are scored on melting
 * temperature, GC content, a G or C at the 3' end, and runs of one base; the pair
 * with the best combined score and the closest matched melting temperatures wins.
 */
export function designPrimerPair(s: DnaSequence, start: number, end: number, options: DesignOptions = {}): PrimerPair | null {
  const opts = {
    targetTm: options.targetTm ?? DEFAULTS.targetTm,
    minLength: options.minLength ?? DEFAULTS.minLength,
    maxLength: options.maxLength ?? DEFAULTS.maxLength,
  };
  const tmOpts = options.tm ?? {};
  const length = end - start;
  if (s.seq.length === 0 || length < opts.minLength * 2) return null;

  const forwards = candidates(s, start, 1, opts, tmOpts);
  const reverses = candidates(s, end, -1, opts, tmOpts);
  if (forwards.length === 0 || reverses.length === 0) return null;

  let best: { f: PrimerCandidate; r: PrimerCandidate; score: number } | null = null;
  for (const f of forwards) {
    for (const r of reverses) {
      // A pair whose two melting temperatures are close anneals at one temperature.
      const score = f.penalty + r.penalty + 2 * Math.abs(f.cand.tm - r.cand.tm);
      if (!best || score < best.score) best = { f: f.cand, r: r.cand, score };
    }
  }
  if (!best) return null;

  const warnings: string[] = [];
  // The ends of the product are fixed, so only the length can be varied; a region
  // that is very AT-rich at one end cannot reach a high melting temperature.
  for (const [label, c] of [['forward', best.f], ['reverse', best.r]] as const) {
    const off = c.tm - opts.targetTm;
    if (Math.abs(off) > 3) {
      warnings.push(
        `The ${label} primer melts at ${c.tm.toFixed(1)} °C, ${Math.abs(off).toFixed(1)} °C ${off < 0 ? 'below' : 'above'} the ${opts.targetTm} °C asked for; the ends of this region allow no closer match.`,
      );
    }
  }
  const gap = Math.abs(best.f.tm - best.r.tm);
  if (gap > 3) warnings.push(`The two melting temperatures differ by ${gap.toFixed(1)} °C; under 3 °C is better.`);
  for (const [label, c] of [['forward', best.f], ['reverse', best.r]] as const) {
    if (c.gc < 0.4 || c.gc > 0.6) warnings.push(`The ${label} primer is ${(c.gc * 100).toFixed(0)}% GC; 40–60% is better.`);
    const last = c.sequence[c.sequence.length - 1];
    if (last !== 'G' && last !== 'C') warnings.push(`The ${label} primer does not end in G or C, so its 3' end binds less firmly.`);
    if (longestRun(c.sequence) >= 4) warnings.push(`The ${label} primer has ${longestRun(c.sequence)} of the same base in a row.`);
  }

  return {
    forward: best.f,
    reverse: best.r,
    productStart: start,
    productEnd: end,
    productLength: length,
    warnings,
  };
}
