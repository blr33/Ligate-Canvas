/**
 * Protein sequences: the residue alphabet, and the handful of numbers that a
 * cloning app is asked for about a translated product. Every constant here is
 * a standard physical value (residue masses, side-chain pKa values, molar
 * absorptivities) rather than a fitted or trained quantity.
 */

export type ResidueClass = 'nonpolar' | 'polar' | 'acidic' | 'basic' | 'aromatic' | 'special';

export interface AminoAcid {
  /** Single-letter code. */
  code: string;
  /** Three-letter code. */
  three: string;
  name: string;
  class: ResidueClass;
  /** Average residue mass in daltons, water already removed. */
  mass: number;
}

export const AMINO_ACIDS: Record<string, AminoAcid> = {
  A: { code: 'A', three: 'Ala', name: 'Alanine', class: 'nonpolar', mass: 71.0788 },
  R: { code: 'R', three: 'Arg', name: 'Arginine', class: 'basic', mass: 156.1875 },
  N: { code: 'N', three: 'Asn', name: 'Asparagine', class: 'polar', mass: 114.1038 },
  D: { code: 'D', three: 'Asp', name: 'Aspartic acid', class: 'acidic', mass: 115.0886 },
  C: { code: 'C', three: 'Cys', name: 'Cysteine', class: 'special', mass: 103.1388 },
  E: { code: 'E', three: 'Glu', name: 'Glutamic acid', class: 'acidic', mass: 129.1155 },
  Q: { code: 'Q', three: 'Gln', name: 'Glutamine', class: 'polar', mass: 128.1307 },
  G: { code: 'G', three: 'Gly', name: 'Glycine', class: 'special', mass: 57.0519 },
  H: { code: 'H', three: 'His', name: 'Histidine', class: 'basic', mass: 137.1411 },
  I: { code: 'I', three: 'Ile', name: 'Isoleucine', class: 'nonpolar', mass: 113.1594 },
  L: { code: 'L', three: 'Leu', name: 'Leucine', class: 'nonpolar', mass: 113.1594 },
  K: { code: 'K', three: 'Lys', name: 'Lysine', class: 'basic', mass: 128.1741 },
  M: { code: 'M', three: 'Met', name: 'Methionine', class: 'nonpolar', mass: 131.1926 },
  F: { code: 'F', three: 'Phe', name: 'Phenylalanine', class: 'aromatic', mass: 147.1766 },
  P: { code: 'P', three: 'Pro', name: 'Proline', class: 'special', mass: 97.1167 },
  S: { code: 'S', three: 'Ser', name: 'Serine', class: 'polar', mass: 87.0782 },
  T: { code: 'T', three: 'Thr', name: 'Threonine', class: 'polar', mass: 101.1051 },
  W: { code: 'W', three: 'Trp', name: 'Tryptophan', class: 'aromatic', mass: 186.2132 },
  Y: { code: 'Y', three: 'Tyr', name: 'Tyrosine', class: 'aromatic', mass: 163.1760 },
  V: { code: 'V', three: 'Val', name: 'Valine', class: 'nonpolar', mass: 99.1326 },
};

/** Colours by side-chain character, used wherever residues are shaded. */
export const RESIDUE_CLASS_COLORS: Record<ResidueClass, string> = {
  nonpolar: '#9BB3D4',
  polar: '#22C3A6',
  acidic: '#FF6B57',
  basic: '#4FA3F7',
  aromatic: '#9B8DF0',
  special: '#FFB627',
};

const WATER = 18.0153;

/** Keep letters only, upper-cased. `*` is kept, since it marks a stop. */
export function normalizeProtein(raw: string): string {
  return raw.replace(/[^A-Za-z*]/g, '').toUpperCase();
}

export function isKnownResidue(code: string): boolean {
  return Object.prototype.hasOwnProperty.call(AMINO_ACIDS, code);
}

/** Residues only: stops, gaps and unknown letters do not count towards length. */
export function residueCount(seq: string): number {
  let n = 0;
  for (const ch of seq) if (isKnownResidue(ch)) n++;
  return n;
}

/** Average molecular mass in daltons. Unknown letters are skipped. */
export function molecularWeight(seq: string): number {
  let sum = 0;
  let n = 0;
  for (const ch of seq) {
    const aa = AMINO_ACIDS[ch];
    if (aa) {
      sum += aa.mass;
      n++;
    }
  }
  return n === 0 ? 0 : sum + WATER;
}

/** Side-chain pKa values, with the free termini. */
const PKA = {
  cTerm: 3.65,
  nTerm: 8.2,
  D: 3.9, E: 4.07, C: 8.18, Y: 10.46, H: 6.04, K: 10.54, R: 12.48,
} as const;

function chargeAt(counts: Record<string, number>, length: number, ph: number): number {
  if (length === 0) return 0;
  const positive = (pka: number, n: number) => n * (1 / (1 + 10 ** (ph - pka)));
  const negative = (pka: number, n: number) => -n * (1 / (1 + 10 ** (pka - ph)));
  return (
    positive(PKA.nTerm, 1) +
    positive(PKA.K, counts.K ?? 0) +
    positive(PKA.R, counts.R ?? 0) +
    positive(PKA.H, counts.H ?? 0) +
    negative(PKA.cTerm, 1) +
    negative(PKA.D, counts.D ?? 0) +
    negative(PKA.E, counts.E ?? 0) +
    negative(PKA.C, counts.C ?? 0) +
    negative(PKA.Y, counts.Y ?? 0)
  );
}

export function residueCounts(seq: string): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const ch of seq) if (isKnownResidue(ch)) counts[ch] = (counts[ch] ?? 0) + 1;
  return counts;
}

/** Net charge of the chain at a given pH. */
export function netCharge(seq: string, ph: number): number {
  return chargeAt(residueCounts(seq), residueCount(seq), ph);
}

/** The pH at which the net charge is zero, found by bisection. */
export function isoelectricPoint(seq: string): number {
  const counts = residueCounts(seq);
  const length = residueCount(seq);
  if (length === 0) return 0;
  let low = 0;
  let high = 14;
  for (let i = 0; i < 60; i++) {
    const mid = (low + high) / 2;
    if (chargeAt(counts, length, mid) > 0) low = mid;
    else high = mid;
  }
  return (low + high) / 2;
}

/**
 * Molar absorptivity at 280 nm, in M⁻¹ cm⁻¹, from Trp, Tyr and cystines
 * (Pace et al. 1995). `oxidized` assumes every pair of cysteines forms a
 * disulfide; `reduced` assumes none do.
 */
export function extinctionCoefficient(seq: string): { reduced: number; oxidized: number } {
  const counts = residueCounts(seq);
  const reduced = 5500 * (counts.W ?? 0) + 1490 * (counts.Y ?? 0);
  const cystines = Math.floor((counts.C ?? 0) / 2);
  return { reduced, oxidized: reduced + 125 * cystines };
}

/** Fraction of residues whose side chains are nonpolar or aromatic. */
export function hydrophobicFraction(seq: string): number {
  let hydrophobic = 0;
  let total = 0;
  for (const ch of seq) {
    const aa = AMINO_ACIDS[ch];
    if (!aa) continue;
    total++;
    if (aa.class === 'nonpolar' || aa.class === 'aromatic') hydrophobic++;
  }
  return total === 0 ? 0 : hydrophobic / total;
}

export interface CompositionRow {
  code: string;
  three: string;
  name: string;
  class: ResidueClass;
  count: number;
  fraction: number;
}

/** Every residue that occurs, most frequent first. */
export function composition(seq: string): CompositionRow[] {
  const counts = residueCounts(seq);
  const total = residueCount(seq);
  return Object.entries(counts)
    .map(([code, count]) => {
      const aa = AMINO_ACIDS[code] as AminoAcid;
      return { code, three: aa.three, name: aa.name, class: aa.class, count, fraction: total === 0 ? 0 : count / total };
    })
    .sort((a, b) => b.count - a.count || a.code.localeCompare(b.code));
}

/**
 * A colour for every residue, so a translation can be read at a glance. one hue per amino acid, with related residues kept close
 * in colour, and the stop codon in red.
 */
export const RESIDUE_COLORS: Record<string, string> = {
  A: '#B7C7DE', V: '#A6BBD8', L: '#93AFD2', I: '#819FC9', M: '#FFE052', // nonpolar
  F: '#B0A4F2', W: '#9B8DF0', Y: '#8C7BEA', // aromatic
  S: '#6FD8C4', T: '#4FCDB4', N: '#36BFA5', Q: '#22A892', // polar
  D: '#FF8D7D', E: '#FF6B57', // acidic
  K: '#7CBBF9', R: '#4FA3F7', H: '#2E8AE6', // basic
  G: '#FFD27A', P: '#FFB627', C: '#E8A33D', // special
  '*': '#C62828',
  X: '#B0B7C3',
};

/** The colour for one residue letter, grey where the letter is not a residue. */
export function residueColor(code: string): string {
  return RESIDUE_COLORS[code.toUpperCase()] ?? RESIDUE_COLORS['X'] as string;
}
