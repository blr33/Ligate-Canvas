/**
 * Auto-annotation: find known parts in a sequence and propose them as features.
 *
 * Two kinds of pattern are matched.
 *
 * A DNA pattern is a stretch of DNA whose sequence is fixed by what it does, such
 * as a promoter a polymerase must recognise or a site a recombinase must bind.
 * These are matched base for base, with IUPAC ambiguity codes allowed.
 *
 * A protein pattern is a peptide tag, such as a histidine tag. The same peptide can
 * be written in many different codons, so matching its DNA letter for letter would
 * miss most real plasmids. Instead the peptide is turned back into a degenerate
 * nucleotide pattern covering every codon that encodes it, which matches whatever
 * codons were used.
 *
 * Longer parts, such as resistance genes and origins of replication, are not listed
 * here: there is no short, licence-free table of them. They are matched instead
 * against the features of other sequences the user already has open, with
 * `libraryFromDocuments`.
 */

import { IUPAC, reverseComplement } from './sequence';
import type { DnaSequence, Feature, Strand } from './types';

export interface PartPattern {
  name: string;
  type: string;
  /** A nucleotide pattern, IUPAC codes allowed. */
  pattern: string;
  /** Where this pattern comes from, shown to the user. */
  source: string;
  /** True when the pattern was derived from a peptide rather than given as DNA. */
  fromPeptide?: boolean;
}

export interface AnnotationHit {
  name: string;
  type: string;
  start: number;
  end: number;
  strand: Strand;
  source: string;
  /** True when a feature with this name already covers this span. */
  alreadyPresent: boolean;
}

/** Codons for each amino acid, as a single IUPAC-degenerate codon where possible. */
const DEGENERATE_CODONS: Record<string, string[]> = {
  A: ['GCN'], C: ['TGY'], D: ['GAY'], E: ['GAR'], F: ['TTY'],
  G: ['GGN'], H: ['CAY'], I: ['ATH'], K: ['AAR'], L: ['CTN', 'TTR'],
  M: ['ATG'], N: ['AAY'], P: ['CCN'], Q: ['CAR'], R: ['CGN', 'AGR'],
  S: ['TCN', 'AGY'], T: ['ACN'], V: ['GTN'], W: ['TGG'], Y: ['TAY'],
  '*': ['TAA', 'TAG', 'TGA'],
};

/**
 * Turn a peptide into nucleotide patterns covering every codon that encodes it.
 * Leucine, arginine and serine each have two codon families that no single IUPAC
 * code spans, so a peptide containing them yields more than one pattern.
 */
export function peptidePatterns(peptide: string, limit = 64): string[] {
  let out: string[] = [''];
  for (const residue of peptide.toUpperCase()) {
    const codons = DEGENERATE_CODONS[residue];
    if (!codons) return [];
    const next: string[] = [];
    for (const prefix of out) for (const codon of codons) next.push(prefix + codon);
    // A tag with many two-family residues would otherwise blow up combinatorially.
    if (next.length > limit) return out.length === 1 ? [out[0] as string] : out;
    out = next;
  }
  return out;
}

/** Peptide tags that are standard across the field, written as their amino acids. */
const PEPTIDE_TAGS: Array<{ name: string; peptide: string; source: string }> = [
  { name: '6xHis tag', peptide: 'HHHHHH', source: 'standard polyhistidine tag' },
  { name: '8xHis tag', peptide: 'HHHHHHHH', source: 'standard polyhistidine tag' },
  { name: 'FLAG tag', peptide: 'DYKDDDDK', source: 'standard FLAG epitope' },
  { name: 'HA tag', peptide: 'YPYDVPDYA', source: 'influenza haemagglutinin epitope' },
  { name: 'Myc tag', peptide: 'EQKLISEEDL', source: 'human c-Myc epitope' },
  { name: 'Strep-Tag II', peptide: 'WSHPQFEK', source: 'standard Strep-tag II' },
  { name: 'V5 tag', peptide: 'GKPIPNPLLGLDST', source: 'SV5 P/V epitope' },
  { name: 'TEV site', peptide: 'ENLYFQG', source: 'tobacco etch virus protease site' },
  { name: 'Thrombin site', peptide: 'LVPRGS', source: 'thrombin cleavage site' },
  { name: 'Factor Xa site', peptide: 'IEGR', source: 'factor Xa cleavage site' },
  { name: 'SV40 NLS', peptide: 'PKKKRKV', source: 'SV40 large T antigen signal' },
];

/** DNA elements whose sequence is fixed by the protein that must recognise it. */
const DNA_PARTS: Array<{ name: string; type: string; pattern: string; source: string }> = [
  { name: 'T7 promoter', type: 'promoter', pattern: 'TAATACGACTCACTATAG', source: 'bacteriophage T7 promoter' },
  { name: 'T3 promoter', type: 'promoter', pattern: 'AATTAACCCTCACTAAAG', source: 'bacteriophage T3 promoter' },
  { name: 'SP6 promoter', type: 'promoter', pattern: 'ATTTAGGTGACACTATAG', source: 'bacteriophage SP6 promoter' },
  { name: 'T7 terminator', type: 'terminator', pattern: 'CTAGCATAACCCCTTGGGGCCTCTAAACGGGTCTTGAGGGGTTTTTTG', source: 'bacteriophage T7 terminator' },
  { name: 'lac operator', type: 'protein_bind', pattern: 'GGAATTGTGAGCGGATAACAATT', source: 'E. coli lac operator' },
  { name: 'loxP', type: 'protein_bind', pattern: 'ATAACTTCGTATAATGTATGCTATACGAAGTTAT', source: 'bacteriophage P1 loxP site' },
  { name: 'FRT', type: 'protein_bind', pattern: 'GAAGTTCCTATTCTCTAGAAAGTATAGGAACTTC', source: 'yeast 2-micron FRT site' },
  { name: 'M13 forward primer site', type: 'primer_bind', pattern: 'GTAAAACGACGGCCAGT', source: 'M13 sequencing primer' },
  { name: 'M13 reverse primer site', type: 'primer_bind', pattern: 'CAGGAAACAGCTATGAC', source: 'M13 sequencing primer' },
  { name: 'BioBrick prefix', type: 'misc_feature', pattern: 'GAATTCGCGGCCGCTTCTAGAG', source: 'iGEM BioBrick RFC[10] prefix' },
  { name: 'BioBrick suffix', type: 'misc_feature', pattern: 'TACTAGTAGCGGCCGCTGCAG', source: 'iGEM BioBrick RFC[10] suffix' },
];

/** The parts Ligate knows without being given a library. */
export const BUILTIN_PARTS: PartPattern[] = [
  ...DNA_PARTS,
  ...PEPTIDE_TAGS.flatMap(({ name, peptide, source }) =>
    peptidePatterns(peptide).map((pattern): PartPattern => ({
      name,
      type: 'CDS',
      pattern,
      source: `${source} (${peptide})`,
      fromPeptide: true,
    })),
  ),
];

function patternRegex(pattern: string): RegExp | null {
  let source = '';
  for (const ch of pattern.toUpperCase()) {
    const bases = IUPAC[ch];
    if (!bases) return null;
    source += bases.length === 1 ? bases : `[${bases}]`;
  }
  return source ? new RegExp(source, 'g') : null;
}

/**
 * Every place a pattern occurs, on either strand. On a circular sequence a part
 * that runs across the origin is found too.
 */
function findPattern(s: DnaSequence, pattern: string): Array<{ start: number; end: number; strand: Strand }> {
  const n = s.seq.length;
  const hits: Array<{ start: number; end: number; strand: Strand }> = [];
  if (n === 0 || pattern.length === 0 || pattern.length > n) return hits;

  // Searching the sequence written twice finds matches that wrap the origin; the
  // overlap is trimmed to the pattern's length so nothing is found twice.
  const haystack = s.topology === 'circular' ? s.seq + s.seq.slice(0, pattern.length - 1) : s.seq;

  for (const strand of [1, -1] as Strand[]) {
    const probe = strand === 1 ? pattern : reverseComplement(pattern);
    const re = patternRegex(probe);
    if (!re) continue;
    re.lastIndex = 0;
    for (let m = re.exec(haystack); m !== null; m = re.exec(haystack)) {
      // Overlapping copies of a repeated part are all real, so step on by one.
      re.lastIndex = m.index + 1;
      if (m.index >= n) break;
      hits.push({ start: m.index, end: (m.index + pattern.length) % n || n, strand });
    }
  }
  return hits;
}

/** True when the document already has a feature of this name over this span. */
function covered(features: Feature[], name: string, start: number, end: number): boolean {
  return features.some((f) => f.name === name && Math.abs(f.start - start) <= 3 && Math.abs(f.end - end) <= 3);
}

/**
 * Find the parts of `library` that occur in `doc`. Hits are returned in sequence
 * order; those the document already annotates are marked rather than dropped, so
 * the user can see that the detection agrees with what is there.
 */
export function detectParts(doc: DnaSequence, library: PartPattern[] = BUILTIN_PARTS): AnnotationHit[] {
  const hits: AnnotationHit[] = [];
  const seen = new Set<string>();

  for (const part of library) {
    for (const hit of findPattern(doc, part.pattern)) {
      // The same part can be reached by several degenerate patterns of one peptide.
      const key = `${part.name}:${hit.start}:${hit.end}:${hit.strand}`;
      if (seen.has(key)) continue;
      seen.add(key);
      hits.push({
        name: part.name,
        type: part.type,
        start: hit.start,
        end: hit.end,
        strand: hit.strand,
        source: part.source,
        alreadyPresent: covered(doc.features, part.name, hit.start, hit.end),
      });
    }
  }

  return hits.sort((a, b) => a.start - b.start || b.end - a.end || a.name.localeCompare(b.name));
}

/**
 * A library built from the features of other sequences the user has open. This is
 * how longer parts are recognised: annotate one plasmid by hand, or open a vector
 * map that already carries its features, and every other sequence can be matched
 * against it.
 */
export function libraryFromDocuments(docs: DnaSequence[], exceptId?: string, minLength = 12): PartPattern[] {
  const out: PartPattern[] = [];
  const seen = new Set<string>();

  for (const doc of docs) {
    if (doc.id === exceptId) continue;
    for (const f of doc.features) {
      // A feature that wraps the origin is stored with end before start.
      const pattern = f.end > f.start
        ? doc.seq.slice(f.start, f.end)
        : doc.seq.slice(f.start) + doc.seq.slice(0, f.end);
      if (pattern.length < minLength) continue;
      const body = f.strand === 1 ? pattern : reverseComplement(pattern);
      const key = `${f.name}:${body}`;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push({ name: f.name, type: f.type, pattern: body, source: `from ${doc.name}` });
    }
  }
  return out;
}
