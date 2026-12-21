/**
 * Two ways of joining several fragments at once.
 *
 * Gibson assembly joins fragments that share identical ends: an exonuclease
 * chews back one strand, the matching ends anneal, and the gaps are filled
 * and sealed. The planning job is to find the shared ends and work out what
 * order the fragments go in, or to design the primers that add those ends.
 *
 * Golden Gate uses a Type IIS enzyme, which cuts outside its own recognition
 * site. Each fragment is released with a chosen four-base overhang, the site
 * itself is left behind in the backbone, and the overhangs decide the order.
 */

import { digest, endsCompatible, type Fragment, ligate, reverseComplementFragment } from './cloning';
import { type Enzyme, ENZYMES, findCutSites } from './enzymes';
import { meltingTemp } from './primers';
import { newId, reverseComplement } from './sequence';
import type { DnaSequence, Feature } from './types';

/* ------------------------------------------------------------------ *
 * Gibson assembly
 * ------------------------------------------------------------------ */

export interface GibsonOptions {
  minOverlap?: number;
  maxOverlap?: number;
  /** Ask for a circular product, which needs the last end to meet the first. */
  circular?: boolean;
  name?: string;
}

export interface Placed {
  id: string;
  name: string;
  /** True when the fragment had to be turned round to fit. */
  flipped: boolean;
  seq: string;
  features: Feature[];
}

export interface Overlap {
  /** Index in `order` of the fragment on the left of the join. */
  from: number;
  to: number;
  length: number;
  sequence: string;
}

export interface GibsonPlan {
  ok: boolean;
  order: Placed[];
  overlaps: Overlap[];
  product?: DnaSequence;
  circular: boolean;
  problems: string[];
}

/** The longest shared end: a suffix of `left` that is also a prefix of `right`. */
export function sharedEnd(left: string, right: string, min: number, max: number): string {
  const longest = Math.min(max, left.length, right.length);
  for (let length = longest; length >= min; length--) {
    if (left.slice(left.length - length) === right.slice(0, length)) return right.slice(0, length);
  }
  return '';
}

function placedOf(doc: DnaSequence, flipped: boolean): Placed {
  const n = doc.seq.length;
  return {
    id: doc.id,
    name: doc.name,
    flipped,
    seq: flipped ? reverseComplement(doc.seq) : doc.seq,
    features: flipped
      ? doc.features.map((f) => ({
          ...f,
          start: n - f.end,
          end: n - f.start,
          strand: (f.strand === 1 ? -1 : 1) as Feature['strand'],
        }))
      : doc.features,
  };
}

/**
 * Work out what order the fragments go in and where they overlap. The first
 * fragment stays as it is, the way a vector backbone sets the orientation of
 * an assembly; the rest may be turned round.
 */
export function planGibson(fragments: DnaSequence[], options: GibsonOptions = {}): GibsonPlan {
  const min = options.minOverlap ?? 20;
  const max = options.maxOverlap ?? 60;
  const wantCircular = options.circular ?? true;
  const problems: string[] = [];

  if (fragments.length < 2) {
    return { ok: false, order: [], overlaps: [], circular: false, problems: ['Gibson assembly needs at least two fragments.'] };
  }
  for (const f of fragments) {
    if (f.topology === 'circular') {
      problems.push(`${f.name} is circular. Cut it or amplify it first; Gibson joins linear pieces.`);
    }
  }
  if (problems.length > 0) {
    return { ok: false, order: [], overlaps: [], circular: false, problems };
  }

  const first = placedOf(fragments[0] as DnaSequence, false);
  const rest = fragments.slice(1);
  const chosen: Placed[] = [first];
  const used = new Array<boolean>(rest.length).fill(false);
  const overlaps: Overlap[] = [];

  const extend = (): boolean => {
    if (chosen.length === fragments.length) return true;
    const tail = chosen[chosen.length - 1] as Placed;
    for (let i = 0; i < rest.length; i++) {
      if (used[i]) continue;
      for (const flipped of [false, true]) {
        const candidate = placedOf(rest[i] as DnaSequence, flipped);
        const shared = sharedEnd(tail.seq, candidate.seq, min, max);
        if (shared === '') continue;
        used[i] = true;
        chosen.push(candidate);
        overlaps.push({ from: chosen.length - 2, to: chosen.length - 1, length: shared.length, sequence: shared });
        if (extend()) return true;
        overlaps.pop();
        chosen.pop();
        used[i] = false;
      }
    }
    return false;
  };

  if (!extend()) {
    const names = rest.map((f) => f.name).join(', ');
    return {
      ok: false,
      order: [],
      overlaps: [],
      circular: false,
      problems: [
        `No order of these fragments shares ends of at least ${min} bp.`,
        `Starting from ${first.name}, nothing in ${names} carried on from it.`,
        'Design the assembly primers below, which add the shared ends for you.',
      ],
    };
  }

  const last = chosen[chosen.length - 1] as Placed;
  const closing = sharedEnd(last.seq, first.seq, min, max);
  const circular = closing !== '';
  if (wantCircular && !circular) {
    problems.push(`${last.name} does not share an end with ${first.name}, so the product stays linear.`);
  }

  let seq = first.seq;
  const features: Feature[] = first.features.map((f) => ({ ...f, id: newId('feat') }));
  for (const overlap of overlaps) {
    const piece = chosen[overlap.to] as Placed;
    const offset = seq.length - overlap.length;
    seq += piece.seq.slice(overlap.length);
    for (const f of piece.features) {
      features.push({ ...f, id: newId('feat'), start: f.start + offset, end: f.end + offset });
    }
  }
  if (circular) {
    seq = seq.slice(0, seq.length - closing.length);
    overlaps.push({ from: chosen.length - 1, to: 0, length: closing.length, sequence: closing });
  }

  const product: DnaSequence = {
    id: newId('seq'),
    name: options.name ?? `${first.name} assembly`,
    seq,
    topology: circular ? 'circular' : 'linear',
    features: features.filter((f) => f.end <= seq.length),
    primers: [],
    history: [
      {
        id: newId('step'),
        kind: 'gibson',
        description:
          `Gibson assembly of ${chosen.length} fragments: ${chosen.map((p) => `${p.name}${p.flipped ? ' (reversed)' : ''}`).join(' + ')}.`,
        at: new Date().toISOString(),
        parents: fragments.map((f) => f.id),
      },
    ],
  };

  return { ok: true, order: chosen, overlaps, product, circular, problems };
}

export interface AssemblyPrimer {
  name: string;
  /** The whole primer: the 5' tail that adds the shared end, then the part that anneals. */
  sequence: string;
  tail: string;
  anneal: string;
  /** Melting temperature of the annealing part alone, which is what matters. */
  tm: number;
}

export interface AssemblyPrimerPair {
  fragmentId: string;
  fragmentName: string;
  forward: AssemblyPrimer;
  reverse: AssemblyPrimer;
}

export interface AssemblyPrimerOptions {
  tailLength?: number;
  targetTm?: number;
  minAnneal?: number;
  maxAnneal?: number;
  circular?: boolean;
}

/** The annealing length whose melting temperature comes closest to the target. */
function bestAnneal(seq: string, target: number, min: number, max: number, fromEnd: boolean): string {
  let best = fromEnd ? seq.slice(seq.length - min) : seq.slice(0, min);
  let bestGap = Infinity;
  for (let length = min; length <= Math.min(max, seq.length); length++) {
    const candidate = fromEnd ? seq.slice(seq.length - length) : seq.slice(0, length);
    const gap = Math.abs(meltingTemp(candidate) - target);
    if (gap < bestGap) {
      bestGap = gap;
      best = candidate;
    }
  }
  return best;
}

/**
 * Primers that add the shared ends. Each fragment is amplified with a 5' tail
 * copied from the neighbour it has to meet, so the products overlap even
 * though the starting fragments do not.
 */
export function assemblyPrimers(order: DnaSequence[], options: AssemblyPrimerOptions = {}): AssemblyPrimerPair[] {
  const tailLength = options.tailLength ?? 20;
  const target = options.targetTm ?? 60;
  const minAnneal = options.minAnneal ?? 18;
  const maxAnneal = options.maxAnneal ?? 30;
  const circular = options.circular ?? true;
  const n = order.length;

  return order.map((fragment, i) => {
    const previous = i === 0 ? (circular ? order[n - 1] : undefined) : order[i - 1];
    const next = i === n - 1 ? (circular ? order[0] : undefined) : order[i + 1];

    const forwardAnneal = bestAnneal(fragment.seq, target, minAnneal, maxAnneal, false);
    const reverseAnnealTop = bestAnneal(fragment.seq, target, minAnneal, maxAnneal, true);
    const forwardTail = previous ? previous.seq.slice(Math.max(0, previous.seq.length - tailLength)) : '';
    const reverseTailTop = next ? next.seq.slice(0, tailLength) : '';

    return {
      fragmentId: fragment.id,
      fragmentName: fragment.name,
      forward: {
        name: `${fragment.name}_F`,
        sequence: forwardTail + forwardAnneal,
        tail: forwardTail,
        anneal: forwardAnneal,
        tm: meltingTemp(forwardAnneal),
      },
      reverse: {
        name: `${fragment.name}_R`,
        sequence: reverseComplement(reverseAnnealTop + reverseTailTop),
        tail: reverseComplement(reverseTailTop),
        anneal: reverseComplement(reverseAnnealTop),
        tm: meltingTemp(reverseAnnealTop),
      },
    };
  });
}

/* ------------------------------------------------------------------ *
 * Golden Gate assembly
 * ------------------------------------------------------------------ */

/** Type IIS enzymes cut outside their recognition site, which is the point. */
export const TYPE_IIS: Enzyme[] = ['BsaI', 'BsmBI', 'BbsI', 'Esp3I', 'SapI', 'PaqCI', 'AarI']
  .map((name) => ENZYMES.find((e) => e.name === name))
  .filter((e): e is Enzyme => e !== undefined);

export interface GoldenGatePiece {
  fragmentId: string;
  fragmentName: string;
  flipped: boolean;
  length: number;
  leftOverhang: string;
  rightOverhang: string;
}

export interface GoldenGatePlan {
  ok: boolean;
  enzyme: string;
  order: GoldenGatePiece[];
  product?: DnaSequence;
  circular: boolean;
  problems: string[];
}

function linearRecord(seq: string): DnaSequence {
  return { id: 'tmp', name: 'tmp', seq, topology: 'linear', features: [], primers: [], history: [] };
}

/** The piece a Type IIS digest releases: sticky at both ends, site left behind. */
function releasedPieces(doc: DnaSequence, enzyme: Enzyme): Fragment[] {
  return digest(doc, [enzyme]).filter(
    (f) =>
      f.left.kind !== 'blunt' &&
      f.right.kind !== 'blunt' &&
      findCutSites(linearRecord(f.seq), [enzyme]).length === 0,
  );
}

/**
 * Cut every fragment with the chosen Type IIS enzyme and put the released
 * pieces in the one order their overhangs allow.
 */
export function planGoldenGate(fragments: DnaSequence[], enzyme: Enzyme, name?: string): GoldenGatePlan {
  const problems: string[] = [];
  if (fragments.length < 2) {
    return { ok: false, enzyme: enzyme.name, order: [], circular: false, problems: ['Golden Gate needs at least two fragments.'] };
  }

  const pieces: Fragment[] = [];
  for (const doc of fragments) {
    const sites = findCutSites(doc, [enzyme]);
    if (sites.length > 2) {
      problems.push(
        `${enzyme.name} cuts ${doc.name} ${sites.length} times. Golden Gate needs one site at each end ` +
        'and none in between; remove the internal sites first.',
      );
      continue;
    }
    const released = releasedPieces(doc, enzyme);
    if (released.length === 0) {
      problems.push(
        sites.length === 0
          ? `${doc.name} has no ${enzyme.name} site. Add one at each end, pointing inwards.`
          : `${doc.name} has ${sites.length} ${enzyme.name} site${sites.length === 1 ? '' : 's'}, which does not release a piece with an overhang at each end.`,
      );
      continue;
    }
    if (released.length > 1) {
      problems.push(`${enzyme.name} releases ${released.length} pieces from ${doc.name}, so which one to use is not decided.`);
      continue;
    }
    const piece = released[0] as Fragment;
    pieces.push({ ...piece, sourceName: doc.name, id: doc.id });
  }

  if (pieces.length < 2) {
    return { ok: false, enzyme: enzyme.name, order: [], circular: false, problems };
  }

  for (const piece of pieces) {
    for (const end of [piece.left, piece.right]) {
      if (end.overhang === reverseComplement(end.overhang)) {
        problems.push(`The ${end.overhang} overhang on ${piece.sourceName} is its own reverse complement, so that end can join itself.`);
      }
    }
  }

  // Order the pieces by following compatible overhangs from the first one.
  const chosen: Array<{ fragment: Fragment; flipped: boolean }> = [{ fragment: pieces[0] as Fragment, flipped: false }];
  const remaining = pieces.slice(1);
  while (remaining.length > 0) {
    const tail = chosen[chosen.length - 1] as { fragment: Fragment };
    const matches: Array<{ fragment: Fragment; flipped: boolean }> = [];
    for (const piece of remaining) {
      for (const flipped of [false, true]) {
        const oriented = flipped ? reverseComplementFragment(piece) : piece;
        if (endsCompatible(tail.fragment.right, oriented.left)) {
          matches.push({ fragment: { ...oriented, id: piece.id, sourceName: piece.sourceName }, flipped });
        }
      }
    }
    if (matches.length === 0) {
      problems.push(`Nothing carries on from ${tail.fragment.sourceName}: no other piece has an overhang matching ${tail.fragment.right.overhang}.`);
      break;
    }
    if (matches.length > 1) {
      problems.push(`More than one piece can follow ${tail.fragment.sourceName}, so the order is not decided. Choose different overhangs.`);
    }
    const next = matches[0] as { fragment: Fragment; flipped: boolean };
    chosen.push(next);
    const at = remaining.findIndex((p) => p.id === next.fragment.id);
    if (at >= 0) remaining.splice(at, 1);
  }

  const joined = chosen.length === pieces.length
    ? ligate(chosen.map((c) => c.fragment), name ?? `${pieces[0]?.sourceName ?? 'Golden Gate'} assembly`)
    : null;
  if (joined && !joined.circular) {
    problems.push('The pieces join in order but the last overhang does not meet the first, so the product stays linear.');
  }
  if (joined) {
    joined.sequence.history = [
      {
        id: newId('step'),
        kind: 'golden-gate',
        description: `Golden Gate assembly with ${enzyme.name}: ${chosen.map((c) => c.fragment.sourceName).join(' + ')}.`,
        at: new Date().toISOString(),
        parents: fragments.map((f) => f.id),
      },
    ];
  }

  const order: GoldenGatePiece[] = chosen.map(({ fragment, flipped }) => ({
    fragmentId: fragment.id,
    fragmentName: fragment.sourceName,
    flipped,
    length: fragment.seq.length,
    leftOverhang: fragment.left.overhang,
    rightOverhang: fragment.right.overhang,
  }));

  return {
    ok: joined !== null && joined.circular,
    enzyme: enzyme.name,
    order,
    product: joined?.sequence,
    circular: joined?.circular ?? false,
    problems,
  };
}
