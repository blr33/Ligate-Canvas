/** Core data model. No interface dependencies live in this folder. */

export type Topology = 'circular' | 'linear';
export type Strand = 1 | -1;

/** An annotated region. `start` is 0-based inclusive, `end` is exclusive. */
export interface Feature {
  id: string;
  name: string;
  type: string;
  start: number;
  end: number;
  strand: Strand;
  color?: string;
  notes?: Record<string, string>;
  /** True when the feature runs across the origin of a circular sequence. */
  wraps?: boolean;
  /** Deleting a derived translation leaves its coding annotation intact. */
  translationDeleted?: boolean;
}

export interface Primer {
  /** Source qualifiers for a document-local primer from a GenBank record. */
  genbank?: Pick<Feature,'type'|'color'|'notes'>;
  /** When set, the repository array carries the user-defined row order. */
  manualOrder?: boolean;
  /** Absent for the global repository in this workspace. */
  repositoryId?:string;
  /** Additional columns retained from the repository spreadsheet. */
  fields?:Record<string,string>;
  /** Optional group local to this sequence. */
  pairId?:string;
  /** Document-local annotation. Edge is a 0-based boundary at the 3′ end. */
  site?: {edge:number;strand:Strand};
  author?:string;
  createdAt?:string;
  /** Number of leading letters to show outside the paired outline. */
  overhang?: number;
  id: string;
  name: string;
  sequence: string;
  notes?: string;
  /**
   * The repository oligo this primer is. A primer on a sequence that carries
   * one is the same object as the repository entry, so editing the entry
   * changes it here too, rather than leaving a stale copy behind.
   */
  oligoId?: string;
  /** When it was added to the repository. */
  addedAt?: string;
}

/** One recorded step in how a construct was made. */
export interface HistoryStep {
  id: string;
  kind: string;
  description: string;
  at: string;
  parents?: string[];
}

/**
 * What the sequence is meant to be, which decides how it is drawn and what
 * can be done to it. `topology` still says whether the molecule is closed;
 * an oligo is a short single strand, so it is always linear.
 */
export type MoleculeType = 'plasmid' | 'linear' | 'oligo' | 'rna' | 'part';

interface RecordDetails {
  customFields?:Record<string,string>;
  trashed?:{folder:string|null;at:string};
}
export interface DnaSequence extends RecordDetails {
  id: string;
  /** Absent on records written before protein and notebook items existed. */
  kind?: 'dna';
  name: string;
  /** Upper-case bases, IUPAC codes allowed. */
  seq: string;
  topology: Topology;
  molecule?: MoleculeType;
  features: Feature[];
  primers: Primer[];
  history: HistoryStep[];
  description?: string;
}

/** A protein, held as its own item rather than as a view of some DNA. */
export interface ProteinSequence extends RecordDetails {
  id: string;
  kind: 'protein';
  name: string;
  /** Upper-case one-letter residue codes. `*` marks a stop. */
  seq: string;
  /** Regions numbered in residues, not bases. */
  features: Feature[];
  history: HistoryStep[];
  description?: string;
  /** Where the protein came from, when it was translated here. */
  translatedFrom?: { documentId: string; documentName: string; start: number; end: number; strand: Strand };
}

/** One block of a notebook entry: a run of text, or a table of results. */
export type NoteBlock =
  | { id: string; kind: 'text'; text: string; html?: string }
  | { id: string; kind: 'date'; date: string }
  | { id: string; kind: 'image'; src: string; caption: string; width?: number }
  | { id: string; kind: 'table'; caption: string; header: string[]; rows: string[][]; align?: ('left'|'center'|'right')[][] };

/** A notebook entry: dated text and tables, with the items it refers to. */
export interface NotebookEntry extends RecordDetails {
  attachment?:{name:string;data:string};
  id: string;
  kind: 'notebook';
  name: string;
  blocks: NoteBlock[];
  createdAt: string;
  updatedAt: string;
  /** Ids of sequences this entry is about. */
  links: string[];
}

export type Item = DnaSequence | ProteinSequence | NotebookEntry;
export type ItemKind = 'dna' | 'protein' | 'notebook';

export function itemKind(item: Item): ItemKind {
  return (item as { kind?: ItemKind }).kind ?? 'dna';
}

export function isDna(item: Item): item is DnaSequence {
  return itemKind(item) === 'dna';
}

export function isProtein(item: Item): item is ProteinSequence {
  return itemKind(item) === 'protein';
}

export function isNotebook(item: Item): item is NotebookEntry {
  return itemKind(item) === 'notebook';
}

/** What a sequence is, for the sidebar and the status bar. */
export function moleculeOf(doc: DnaSequence): MoleculeType {
  return doc.molecule ?? (doc.topology === 'circular' ? 'plasmid' : 'linear');
}

export const MOLECULE_LABELS: Record<MoleculeType, string> = {
  plasmid: 'Plasmid',
  linear: 'Linear DNA',
  oligo: 'Oligo',
  rna: 'RNA',
  part: 'Part',
};

export const FEATURE_TYPE_COLORS: Record<string, string> = {
  CDS: '#288776',
  gene: '#458A82',
  promoter: '#C28C37',
  terminator: '#CE7041',
  rep_origin: '#548FB0',
  misc_feature: '#8374B9',
  primer_bind: '#517FAB',
  RBS: '#C28C37',
  polyA_signal: '#CE7041',
  protein_bind: '#8374B9',
};

const DEFAULT_COLOR = '#8C9BB5';

/**
 * A hex colour, and nothing else. Feature colours come out of files that
 * other people wrote, and these values are handed to CSS and SVG. A value
 * such as `url(https://example.com/pixel.png)` in a `background` would make
 * the app fetch that address and tell its owner the file had been opened,
 * so anything that is not plainly a colour is discarded.
 */
export function sanitizeColor(value: string | undefined): string | undefined {
  if (value === undefined) return undefined;
  const trimmed = value.trim();
  return /^#(?:[0-9a-f]{3}|[0-9a-f]{4}|[0-9a-f]{6}|[0-9a-f]{8})$/i.test(trimmed) ? trimmed : undefined;
}

export function featureColor(f: Feature): string {
  return sanitizeColor(f.color) ?? FEATURE_TYPE_COLORS[f.type] ?? DEFAULT_COLOR;
}
