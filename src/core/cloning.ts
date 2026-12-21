import type { DnaSequence, Feature, HistoryStep } from './types';
import type { CutSite, Enzyme } from './enzymes';
import { findCutSites } from './enzymes';
import { newId, reverseComplement, subsequence } from './sequence';

/** One end of a double-stranded fragment. */
export interface End {
  /** The single-stranded overhang, written 5' to 3'. Empty when blunt. */
  overhang: string;
  kind: 'blunt' | "5'" | "3'";
  /** Name of the enzyme that made this end, when it came from a digest. */
  enzyme?: string;
}

export interface Fragment {
  id: string;
  /** Top strand of the double-stranded part, excluding overhangs. */
  seq: string;
  left: End;
  right: End;
  features: Feature[];
  /** Position in the parent sequence where this fragment began. */
  sourceStart: number;
  sourceName: string;
}

const BLUNT: End = { overhang: '', kind: 'blunt' };

/**
 * Cut a sequence with the given enzymes and return the fragments.
 * A circular sequence cut once gives one linear fragment.
 */
export function digest(s: DnaSequence, enzymes: Enzyme[]): Fragment[] {
  const sites = findCutSites(s, enzymes);
  return fragmentsFromSites(s, sites);
}

export function fragmentsFromSites(s: DnaSequence, sites: CutSite[]): Fragment[] {
  const n = s.seq.length;
  if (sites.length === 0) {
    return [
      {
        id: newId('frag'),
        seq: s.seq,
        left: BLUNT,
        right: BLUNT,
        features: s.features,
        sourceStart: 0,
        sourceName: s.name,
      },
    ];
  }

  const ordered = [...sites].sort((a, b) => a.topCut - b.topCut);
  const cuts = ordered.map((site) => ({
    top: site.topCut,
    bottom: site.bottomCut,
    enzyme: site.enzyme.name,
  }));

  const out: Fragment[] = [];
  const pairs: Array<[typeof cuts[number], typeof cuts[number]]> = [];
  for (let i = 0; i + 1 < cuts.length; i++) {
    pairs.push([cuts[i] as typeof cuts[number], cuts[i + 1] as typeof cuts[number]]);
  }
  if (s.topology === 'circular' && cuts.length >= 1) {
    pairs.push([cuts[cuts.length - 1] as typeof cuts[number], cuts[0] as typeof cuts[number]]);
  }

  for (const [a, b] of pairs) {
    out.push(makeFragment(s, a, b, n));
  }

  if (s.topology === 'linear') {
    const first = cuts[0] as typeof cuts[number];
    const last = cuts[cuts.length - 1] as typeof cuts[number];
    out.unshift({
      id: newId('frag'),
      seq: s.seq.slice(0, first.top),
      left: BLUNT,
      right: endFrom(s, first, 'right'),
      features: featuresIn(s, 0, first.top),
      sourceStart: 0,
      sourceName: s.name,
    });
    out.push({
      id: newId('frag'),
      seq: s.seq.slice(Math.max(last.top, last.bottom)),
      left: endFrom(s, last, 'left'),
      right: BLUNT,
      features: featuresIn(s, last.top, n),
      sourceStart: last.top,
      sourceName: s.name,
    });
  }

  return out;
}

function makeFragment(
  s: DnaSequence,
  a: { top: number; bottom: number; enzyme: string },
  b: { top: number; bottom: number; enzyme: string },
  n: number,
): Fragment {
  const start = Math.max(a.top, a.bottom);
  let end = Math.min(b.top, b.bottom);
  if (s.topology === 'circular' && end <= start) end += n;
  return {
    id: newId('frag'),
    seq: subsequence(s, start, end),
    left: endFrom(s, a, 'left'),
    right: endFrom(s, b, 'right'),
    features: featuresIn(s, a.top, b.top < a.top ? b.top + n : b.top),
    sourceStart: start,
    sourceName: s.name,
  };
}

function endFrom(
  s: DnaSequence,
  cut: { top: number; bottom: number; enzyme: string },
  side: 'left' | 'right',
): End {
  const lo = Math.min(cut.top, cut.bottom);
  const hi = Math.max(cut.top, cut.bottom);
  if (lo === hi) return { ...BLUNT, enzyme: cut.enzyme };
  const overhangTop = subsequence(s, lo, hi);
  // A 5' overhang leaves the top strand longer on the right-hand piece.
  const fivePrime = cut.top < cut.bottom;
  const kind: End['kind'] = fivePrime ? "5'" : "3'";
  const overhang = side === 'right'
    ? (fivePrime ? reverseComplement(overhangTop) : overhangTop)
    : (fivePrime ? overhangTop : reverseComplement(overhangTop));
  return { overhang, kind, enzyme: cut.enzyme };
}

function featuresIn(s: DnaSequence, start: number, end: number): Feature[] {
  return s.features
    .filter((f) => f.start >= start && f.end <= end)
    .map((f) => ({ ...f, id: newId('feat'), start: f.start - start, end: f.end - start }));
}

/** Flip a fragment end over end, so it can be joined in the other orientation. */
export function reverseComplementFragment(f: Fragment): Fragment {
  const n = f.seq.length;
  return {
    ...f,
    id: newId('frag'),
    seq: reverseComplement(f.seq),
    left: { ...f.right },
    right: { ...f.left },
    features: f.features.map((feat) => ({
      ...feat,
      id: newId('feat'),
      start: n - feat.end,
      end: n - feat.start,
      strand: (feat.strand === 1 ? -1 : 1) as Feature['strand'],
    })),
  };
}

/** Two ends can be joined when their overhangs are complementary, or both are blunt. */
export function endsCompatible(a: End, b: End): boolean {
  if (a.kind === 'blunt' && b.kind === 'blunt') return true;
  if (a.kind !== b.kind) return false;
  if (a.overhang.length !== b.overhang.length) return false;
  return a.overhang === reverseComplement(b.overhang);
}

export interface LigationResult {
  sequence: DnaSequence;
  /** True when the fragments closed into a circle. */
  circular: boolean;
}

/**
 * Join fragments in the order given. The result is circular when the last
 * fragment's right end can be joined to the first fragment's left end.
 */
export function ligate(fragments: Fragment[], name: string): LigationResult | null {
  if (fragments.length === 0) return null;

  let seq = '';
  const features: Feature[] = [];

  for (let i = 0; i < fragments.length; i++) {
    const f = fragments[i] as Fragment;
    const offset = seq.length;
    if (i > 0) {
      const prev = fragments[i - 1] as Fragment;
      if (!endsCompatible(prev.right, f.left)) return null;
    }
    // The left overhang is single-stranded on this fragment and becomes
    // double-stranded once the join is made, so it is written once.
    const lead = f.left.kind === "5'" ? f.left.overhang : '';
    seq += lead + f.seq;
    for (const feat of f.features) {
      features.push({
        ...feat,
        id: newId('feat'),
        start: feat.start + offset + lead.length,
        end: feat.end + offset + lead.length,
      });
    }
  }

  const first = fragments[0] as Fragment;
  const last = fragments[fragments.length - 1] as Fragment;
  const circular = endsCompatible(last.right, first.left);
  if (circular && first.left.kind === "5'") {
    // The closing overhang is already written at the start of the sequence.
  } else if (!circular && last.right.kind === "5'") {
    seq += reverseComplement(last.right.overhang);
  }

  const history: HistoryStep[] = [
    {
      id: newId('step'),
      kind: 'ligation',
      description: `Ligated ${fragments.length} fragment${fragments.length === 1 ? '' : 's'}: ${fragments
        .map((f) => `${f.sourceName} (${f.seq.length} bp)`)
        .join(' + ')}`,
      at: new Date().toISOString(),
    },
  ];

  return {
    circular,
    sequence: {
      id: newId('seq'),
      name,
      seq,
      topology: circular ? 'circular' : 'linear',
      features,
      primers: [],
      history,
    },
  };
}

/** A restriction cloning run: cut a vector and an insert, then join them. */
export function restrictionClone(
  vector: DnaSequence,
  insert: DnaSequence,
  enzymes: Enzyme[],
  name: string,
): { result: DnaSequence; note: string } | null {
  const vectorFragments = digest(vector, enzymes);
  const insertFragments = digest(insert, enzymes);
  if (vectorFragments.length === 0 || insertFragments.length === 0) return null;

  // The backbone is normally the largest vector piece, and the insert the
  // largest piece that fits it, in either orientation.
  const backbones = [...vectorFragments].sort((a, b) => b.seq.length - a.seq.length);
  const candidates = [...insertFragments]
    .sort((a, b) => b.seq.length - a.seq.length)
    .flatMap((f) => [f, reverseComplementFragment(f)]);

  let backbone: Fragment | undefined;
  let candidate: Fragment | undefined;
  for (const b of backbones) {
    candidate = candidates.find(
      (f) => endsCompatible(b.right, f.left) && endsCompatible(f.right, b.left),
    );
    if (candidate) {
      backbone = b;
      break;
    }
  }
  if (!backbone || !candidate) return null;

  const joined = ligate([backbone, candidate], name);
  if (!joined) return null;

  joined.sequence.history = [
    ...vector.history,
    ...insert.history,
    {
      id: newId('step'),
      kind: 'restriction-clone',
      description:
        `Restriction cloning with ${enzymes.map((e) => e.name).join(' and ')}: ` +
        `inserted a ${candidate.seq.length} bp fragment from ${insert.name} ` +
        `into ${vector.name} (${backbone.seq.length} bp backbone).`,
      at: new Date().toISOString(),
      parents: [vector.id, insert.id],
    },
  ];

  return {
    result: joined.sequence,
    note: joined.circular ? 'Closed into a circle.' : 'The product is linear.',
  };
}
