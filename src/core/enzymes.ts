import enzymeData from './enzymes.json';
import type { DnaSequence } from './types';
import { IUPAC, reverseComplement } from './sequence';

export interface Enzyme {
  name: string;
  /** Recognition site, which may contain IUPAC ambiguity codes. */
  site: string;
  size: number;
  /** Cut position on the top strand, counted from the start of the site. */
  fst5: number;
  /** Cut position on the bottom strand, relative to the end of the site. */
  fst3: number;
  /** Overhang length: negative for a 5' overhang, positive for 3', zero for blunt. */
  ovhg: number;
  suppliers: string[];
}

export interface CutSite {
  enzyme: Enzyme;
  /** Start of the recognition site, 0-based. */
  siteStart: number;
  /** Cut index on the top strand. */
  topCut: number;
  /** Cut index on the bottom strand. */
  bottomCut: number;
  strand: 1 | -1;
}

/**
 * Restriction enzymes from REBASE, by way of Biopython's generated table.
 * Only commercially available Type II enzymes with a single cut site are kept.
 */
export const ENZYMES: Enzyme[] = enzymeData as Enzyme[];

const byName = new Map(ENZYMES.map((e) => [e.name, e]));
export function enzymeByName(name: string): Enzyme | undefined {
  return byName.get(name);
}

export function overhangKind(e: Enzyme): 'blunt' | "5'" | "3'" {
  if (e.ovhg === 0) return 'blunt';
  return e.ovhg < 0 ? "5'" : "3'";
}

export function isPalindromic(e: Enzyme): boolean {
  return e.site === reverseComplement(e.site);
}

function siteToRegexSource(site: string): string {
  let out = '';
  for (const ch of site) {
    const bases = IUPAC[ch];
    if (!bases) return '';
    out += bases.length === 1 ? bases : `[${bases}]`;
  }
  return out;
}

const regexCache = new Map<string, RegExp | null>();
function siteRegex(site: string): RegExp | null {
  if (!regexCache.has(site)) {
    const src = siteToRegexSource(site);
    regexCache.set(site, src ? new RegExp(src, 'g') : null);
  }
  return regexCache.get(site) ?? null;
}

/**
 * Find every cut site for the given enzymes. On a circular sequence, sites
 * that run across the origin are found too.
 */
export function findCutSites(s: DnaSequence, enzymes: Enzyme[]): CutSite[] {
  const n = s.seq.length;
  if (n === 0) return [];
  const sites: CutSite[] = [];

  for (const e of enzymes) {
    const search = (text: string, strand: 1 | -1, pattern: string) => {
      const re = siteRegex(pattern);
      if (!re) return;
      re.lastIndex = 0;
      let m: RegExpExecArray | null;
      while ((m = re.exec(text)) !== null) {
        re.lastIndex = m.index + 1; // allow overlapping sites
        if (m.index >= n) break;
        const siteStart = m.index;
        // On the reverse strand the enzyme's own frame is mirrored, so a cut at
        // position p in that frame lands at siteStart + size - p here.
        const topFromSite = strand === 1 ? e.fst5 : -e.fst3;
        const bottomFromSite = strand === 1 ? e.size + e.fst3 : e.size - e.fst5;
        sites.push({
          enzyme: e,
          siteStart,
          topCut: mod(siteStart + topFromSite, n, s.topology),
          bottomCut: mod(siteStart + bottomFromSite, n, s.topology),
          strand,
        });
      }
    };

    // A circular sequence is searched on a doubled string so that sites
    // spanning the origin are not missed.
    const window = Math.min(e.size * 2, n);
    const text = s.topology === 'circular' && n > e.size ? s.seq + s.seq.slice(0, window) : s.seq;
    search(text, 1, e.site);
    if (!isPalindromic(e)) search(text, -1, reverseComplement(e.site));
  }

  sites.sort((a, b) => a.topCut - b.topCut || a.enzyme.name.localeCompare(b.enzyme.name));
  return sites;
}

function mod(x: number, n: number, topology: DnaSequence['topology']): number {
  if (topology !== 'circular') return x;
  return ((x % n) + n) % n;
}

/** Group cut sites by enzyme name. */
export function groupByEnzyme(sites: CutSite[]): Map<string, CutSite[]> {
  const out = new Map<string, CutSite[]>();
  for (const site of sites) {
    const list = out.get(site.enzyme.name);
    if (list) list.push(site);
    else out.set(site.enzyme.name, [site]);
  }
  return out;
}

/** Enzymes that cut the sequence exactly once. */
export function uniqueCutters(sites: CutSite[]): CutSite[] {
  const grouped = groupByEnzyme(sites);
  const out: CutSite[] = [];
  for (const list of grouped.values()) {
    if (list.length === 1 && list[0]) out.push(list[0]);
  }
  return out.sort((a, b) => a.topCut - b.topCut);
}

/** A commonly used starting set: six-base cutters sold by at least three suppliers. */
export const COMMON_ENZYMES: Enzyme[] = ENZYMES.filter(
  (e) => e.size >= 6 && e.suppliers.length >= 3 && !/N/.test(e.site),
);
