import {defaultTracks,type Track,type Tracks} from './tracks';
import { create } from 'zustand';
import type { CutSite, Enzyme } from '../core/enzymes';
import { COMMON_ENZYMES, findCutSites } from '../core/enzymes';
import { parseFasta } from '../core/fasta';
import { parseGenBank } from '../core/genbank';
import type { MultipleAlignment } from '../core/msa';
import type { DnaSequence, Item, MoleculeType, NotebookEntry, Feature, Primer, ProteinSequence, Strand } from '../core/types';
import { deleteRange, duplicate, replaceRange } from '../core/edit';
import { emptySequence, newId, reverseComplementRecord, setOrigin, setTopology } from '../core/sequence';

/** Roughly 50 MB of sequence text, far beyond any ordinary plasmid file. */
const MAX_FILE_CHARACTERS = 50_000_000;

/** The main area of the window: one of these at a time. */
export type ViewTab = 'sequence' | 'linear' | 'map' | 'split' | 'protein' | 'composition' | 'entry';

/** Which views each kind of item offers, in the order they are shown. */
export const VIEWS_BY_KIND = {
  dna: ['sequence', 'linear', 'map', 'split'],
  protein: ['protein', 'composition'],
  notebook: ['entry'],
} as const satisfies Record<string, readonly ViewTab[]>;

/** The side panel: the tables that used to be views of their own. */
export type PanelTab = 'features' | 'primers' | 'enzymes' | 'alignments' | 'history' | 'export';

/** Panels in display order. */
export const PANEL_TABS: readonly PanelTab[] = ['features', 'enzymes', 'primers', 'history', 'alignments', 'export'];
export type Theme = 'light' | 'dark';

/** A folder in the file manager. Folders can hold folders. */
export interface Folder {
  /** Absent for the workspace-wide primer repository. */
  primerFolderId?:string;
  project?:boolean;
  id: string;
  name: string;
  parentId: string | null;
}

export interface Selection {
  start: number;
  end: number;
  strand: Strand;
}

interface AppState {
  readOnly:boolean;
  patchRecord:(id:string,fields:Record<string,string>,trash?:boolean)=>void;
  tracks:Tracks;
  hidden:Set<string>;
  linearSplit:boolean;
  zoom:number;
  rotation:number;
  sequenceZoom:number;
  linearZoom:number;
  adjustMap:(key:'zoom'|'rotation'|'sequenceZoom'|'linearZoom',value:number,continuous:boolean)=>void;
  sidebarOpen:boolean;
  searchOpen:boolean;
  setDisplay:(patch:Partial<Pick<AppState,'zoom'|'rotation'|'linearSplit'|'sidebarOpen'|'searchOpen'|'tracks'|'showEnzymes'|'showFrames'>>)=>void;
  toggleTrack:(key:Track)=>void;
  toggleHidden:(id:string|string[])=>void;
  beginGesture:()=>void;
  closedTabs: string[];
  loadProject: (data:Tracked)=>void;
  documents: DnaSequence[];
  /** Protein items, kept apart from DNA so that DNA code stays DNA code. */
  proteins: ProteinSequence[];
  /** Notebook entries. */
  notes: NotebookEntry[];
  activeId: string | null;
  view: ViewTab;
  selection: Selection | null;
  /**
   * Where typing goes in Sequence Map: a position between two bases, from 0
   * (before the first) to the length of the sequence (after the last).
   */
  cursor: number | null;
  enzymeSet: Enzyme[];
  showEnzymes: boolean;
  onlyUniqueCutters: boolean;
  /** Show all three reading frames of both strands under the bases. */
  showFrames: boolean;
  theme: Theme;
  /** The open side panel, or null when it is closed. */
  panel: PanelTab | null;
  paletteOpen: boolean;
  statusMessage: string | null;
  /** The primer repository: oligos kept outside any one sequence. */
  oligos: Primer[];
  /** Folders in the file manager, and what is in them. */
  folders: Folder[];
  /** Item id to folder id. An item that is not in the map sits at the root. */
  folderOf: Record<string, string>;
  /** Folders the person has collapsed. */
  collapsed: string[];
  /** Saved alignments, newest first. They outlive the dialog that made them. */
  alignments: MultipleAlignment[];
  activeAlignmentId: string | null;

  active: () => DnaSequence | null;
  activeItem: () => Item | null;
  activeProtein: () => ProteinSequence | null;
  activeNote: () => NotebookEntry | null;
  items: () => Item[];
  cutSites: () => CutSite[];

  openDocument: (doc: DnaSequence) => void;
  createSequence: (name: string, molecule: MoleculeType, seq?: string) => DnaSequence;
  createProtein: (protein: Omit<ProteinSequence, 'id' | 'kind' | 'features' | 'history'> & Partial<Pick<ProteinSequence, 'features' | 'history'>>) => ProteinSequence;
  createNote: (name: string, text?: string, links?: string[]) => NotebookEntry;
  updateProtein: (id: string, change: (p: ProteinSequence) => ProteinSequence) => void;
  updateNote: (id: string, change: (n: NotebookEntry) => NotebookEntry) => void;
  closeItem: (id: string) => void;
  openFromText: (name: string, text: string) => number;
  /** Add what a file reader made: sequences and proteins. Returns how many. */
  importTree:(root:string,parent:string|null,rows:{path:string;records:Item[]}[])=>void;
  addImported: (dna: DnaSequence[], proteins: ProteinSequence[]) => number;
  closeDocument: (id: string) => void;
  setActive: (id: string) => void;
  setView: (view: ViewTab) => void;
  setPanel: (panel: PanelTab | null) => void;
  select: (selection: Selection | null, extend?: boolean) => Selection | null;
  update: (id: string, change: (doc: DnaSequence) => DnaSequence) => void;
  addFeature: (feature: Omit<Feature, 'id'>) => void;
  deleteTranslation: (featureId:string) => void;
  removeFeature: (featureId: string) => void;
  attachPrimers: (rows: Primer[],repositoryId?:string) => void;
  addPrimer: (primer: Omit<Primer, 'id'>) => void;
  removePrimer: (primerId: string) => void;
  setEnzymeSet: (enzymes: Enzyme[]) => void;
  toggleShowEnzymes: () => void;
  toggleUniqueCutters: () => void;
  toggleShowFrames: () => void;
  toggleTheme: () => void;
  setPaletteOpen: (open: boolean) => void;
  say: (message: string | null) => void;
  /** One undo history over sequences, annotations, primers, folders and alignments. */
  undo: () => void;
  redo: () => void;
  canUndo: () => boolean;
  canRedo: () => boolean;
  addOligos: (primers: Primer[]) => void;
  duplicateOligo: (id:string) => void;
  removeOligo: (id: string) => void;
  arrangeOligos: (ids:string[],manual:boolean) => void;
  /** Change a repository primer, and every sequence that uses it with it. */
  updateMetadata:(changes:Map<string,Pick<Primer,'notes'|'fields'>>)=>void;
  updateOligo: (id: string, changes: { repositoryId?:string; manualOrder?:boolean; name?: string; sequence?: string; notes?: string; fields?:Record<string,string> }) => void;
  /** Put a repository primer on the sequence now open, as the same object. */
  usePrimerHere: (oligoId: string, documentId?:string) => void;
  destinationId:string|null;
  selectFolder:(id:string|null)=>void;
  renameItem:(id:string,name:string)=>void;
  createFolder: (name: string, parentId?: string | null,project?:boolean) => Folder;
  assignPrimerFolder: (projectId:string,folderId?:string)=>void;
  renameFolder: (id: string, name: string) => void;
  removeFolder: (id: string) => void;
  moveItem: (itemId: string, folderId: string | null) => void;
  toggleFolder: (id: string) => void;
  addAlignment: (alignment: MultipleAlignment) => void;
  removeAlignment: (id: string) => void;
  setActiveAlignment: (id: string | null) => void;
  describeRun: (id: string, name: string, runAt: string | undefined) => void;

  replaceBases: (start: number, end: number, bases: string) => void;
  /** Put the cursor between two bases, clearing any selection. */
  placeCursor: (position: number | null) => void;
  /** Type or paste bases: they replace the selection, or go in at the cursor. */
  applyCursorEdit: (id:string,at:number,value:string|number)=>void;
  typeBases: (bases: string) => void;
  /** Backspace (backward) or Delete (forward): the selection, or one base beside the cursor. */
  deleteAtCursor: (direction: 'backward' | 'forward') => void;
  deleteSelection: () => void;
  copyItem: (sourceId: string, name?: string, folder?: string | null, version?:Item) => void;
  reverseComplementActive: () => void;
  setOriginHere: () => void;
  toggleTopology: () => void;
}

function formatCount(bases: number): string {
  return `${bases.toLocaleString('en-US')} base${bases === 1 ? '' : 's'}`;
}

/** A new item lands beside the one it was made from, which is usually where it belongs. */
function inheritFolder(state: Pick<AppState,"activeId"|"folderOf"|"destinationId">, id: string): Record<string, string> {
  const where = state.destinationId ?? (state.activeId === null ? undefined : state.folderOf[state.activeId]);
  return where === undefined ? state.folderOf : { ...state.folderOf, [id]: where };
}

// Only record data goes to disk. Display and navigation belong to session history.
const TRACKED = ['documents', 'proteins', 'notes', 'folders', 'folderOf', 'oligos', 'alignments'] as const;
export type Tracked = Pick<AppState, (typeof TRACKED)[number]>;

export function trackedOf(state: AppState): Tracked {
  return {
    documents: state.documents,
    proteins: state.proteins,
    notes: state.notes,
    folders: state.folders,
    folderOf: state.folderOf,
    oligos: state.oligos,
    alignments: state.alignments,
  };
}

const HISTORY = [...TRACKED, 'tracks','hidden','linearSplit','zoom','rotation','sequenceZoom','linearZoom','showEnzymes','onlyUniqueCutters',
  'showFrames','enzymeSet','theme','view','panel','activeId','closedTabs','collapsed','activeAlignmentId',
  'sidebarOpen','searchOpen','selection','cursor','destinationId'] as const;
type Snapshot=Pick<AppState,(typeof HISTORY)[number]>;
function snapshot(state:AppState):Snapshot {
  return Object.fromEntries(HISTORY.map(key=>[key,state[key]])) as Snapshot;
}

const MAX_UNDO = 60;
/** Changes of the same kind this close together are one step to undo. */
const COALESCE_MS = 900;

export const useStore = create<AppState>((rawSet, get) => {
  let past: Array<{ state: Snapshot; keys: string }> = [];
  let future: Snapshot[] = [];
  let gesture=0;
  let lastPushAt = 0;
  let restoring = false;
  // Keep the original region fixed across successive Shift-clicks, even across panes.
  let regionAnchor: { doc: string | null; first: Selection; last: Selection } | null = null;
  /** Set by an action whose changes should collapse into one step. */
  let run: string | null = null;

  /**
   * Every change to the tracked state is recorded, so one undo stack covers
   * sequences, annotations, primers, folders and alignments alike. Runs of
   * the same kind of change, such as typing in a notebook entry, collapse
   * into one step rather than one step per keystroke.
   */
  const set: typeof rawSet = ((partial: unknown, replace?: unknown) => {
    if (restoring) return (rawSet as (p: unknown, r?: unknown) => void)(partial, replace);
    if(get().readOnly){
      const state=get();
      const patch=typeof partial==='function'?partial(state):partial;
      if(patch && TRACKED.some(key=>Object.hasOwn(patch,key)&&patch[key]!==state[key])){
        run=null;
        rawSet({statusMessage:'Read-only mode · Unlock from Workspace to edit.'});
        return;
      }
      partial=patch;
    }
    const before = snapshot(get());
    (rawSet as (p: unknown, r?: unknown) => void)(partial, replace);
    const after = get();
    const keys = HISTORY.filter(key=>before[key]!==after[key]);
    const action=run;
    run=null;
    if (!keys.length) return;
    const pointing=keys.every(key=>key==='selection'||key==='cursor');
    if(pointing && before.cursor===after.cursor && before.selection?.start===after.selection?.start &&
      before.selection?.end===after.selection?.end && before.selection?.strand===after.selection?.strand)return;
    const now = Date.now();
    const signature = action ?? (pointing?'range:'+gesture:keys.join(','));
    const previous = past[past.length - 1];
    // Only a run of edits of the same kind collapses; creating something and
    // then editing it stay two steps.
    const sameRun = previous !== undefined
      && previous.keys === signature
      && (signature.startsWith('range:') || (signature.startsWith('gesture:') && now-lastPushAt<350) ||
          (signature.startsWith('edit:') && now - lastPushAt < COALESCE_MS));
    if (!sameRun) {
      past = [...past, { state: before, keys: signature }].slice(-MAX_UNDO);
    }
    lastPushAt = now;
    future = [];
  }) as typeof rawSet;

  const undo = () => {
    if(get().readOnly)return false;
    const previous = past[past.length - 1];
    if (previous === undefined) return false;
    past = past.slice(0, -1);
    future = [snapshot(get()), ...future];
    regionAnchor=null; lastPushAt=0; gesture++;
    restoring = true;
    rawSet(previous.state as Partial<AppState>);
    restoring = false;
    return true;
  };

  const redo = () => {
    if(get().readOnly)return false;
    const next = future[0];
    if (next === undefined) return false;
    future = future.slice(1);
    past = [...past, { state: snapshot(get()), keys: 'redo' }];
    regionAnchor=null; lastPushAt=0; gesture++;
    restoring = true;
    rawSet(next as Partial<AppState>);
    restoring = false;
    return true;
  };

  return ({
  tracks:defaultTracks,hidden:new Set(),linearSplit:false,zoom:1,
  sidebarOpen:typeof window==='undefined'||window.innerWidth>=960,searchOpen:false,
  rotation:0,sequenceZoom:1,linearZoom:1,
  adjustMap:(key,value,continuous)=>{
    if(!Number.isFinite(value)||value===get()[key])return;
    if(continuous)run='gesture:'+key;
    const state=get();
    if(key==='zoom' && value>=2 && state.zoom<2 && state.selection){
      const doc=state.active();
      if(doc?.topology==='circular' && doc.seq.length){
        const mid=(state.selection.start+state.selection.end)/2;
        set({zoom:value,rotation:-2*Math.PI*mid/doc.seq.length});
        return;
      }
    }
    set({[key]:value});
  },
  beginGesture:()=>{gesture++;},
  setDisplay:patch=>set(patch),
  toggleTrack:key=>set(s=>({tracks:{...s.tracks,[key]:!s.tracks[key]}})),
  toggleHidden:id=>set(s=>{
    const hidden=new Set(s.hidden);
    for(const key of Array.isArray(id)?id:[id])if(!hidden.delete(key))hidden.add(key);
    return {hidden};
  }),
  readOnly:false,
  patchRecord:(id,fields,trash)=>set(s=>{
    const item=s.items().find(i=>i.id===id);
    if(!item)return s;
    const folderOf={...s.folderOf};
    let folders=s.folders;
    let trashed=item.trashed;
    if(trash && !trashed){
      let bin=folders.find(f=>f.id==='ligate-trash');
      if(!bin){
        let name='Trash';
        while(folders.some(f=>!f.parentId&&f.name.toLowerCase()===name.toLowerCase()))name+=' (local)';
        bin={name,id:'ligate-trash',parentId:null};
        folders=[...folders,bin];
      }
      trashed={folder:folderOf[id]??null,at:new Date().toISOString()};
      folderOf[id]=bin.id;
    }else if(trash===false && trashed){
      if(trashed.folder && folders.some(f=>f.id===trashed!.folder))folderOf[id]=trashed.folder;
      else delete folderOf[id];
      trashed=undefined;
    }
    const patch=<T extends Item>(i:T):T=>i.id===id?{...i,customFields:fields,trashed}:i;
    return {documents:s.documents.map(patch),proteins:s.proteins.map(patch),notes:s.notes.map(patch),folderOf,folders};
  }),
  closedTabs: [],
  loadProject: data=>{
    past=[];future=[];run=null;regionAnchor=null;
    const first=data.documents[0]??data.proteins[0]??data.notes[0];
    rawSet({...data,destinationId:null,hidden:new Set(),zoom:1,rotation:0,activeId:first?.id??null,closedTabs:[],collapsed:[],selection:null,cursor:null,
      panel:null,activeAlignmentId:null,view:first?.kind==='notebook'?'entry':first?.kind==='protein'?'protein':'sequence'});
  },
  documents: [],
  proteins: [],
  notes: [],
  activeId: null,
  view: 'sequence',
  selection: null,
  cursor: null,
  enzymeSet: COMMON_ENZYMES,
  showEnzymes: true,
  onlyUniqueCutters: true,
  showFrames: false,
  theme: 'light',
  panel: null,
  paletteOpen: false,
  statusMessage: null,
  alignments: [],
  activeAlignmentId: null,
  oligos: [],
  folders: [],
  folderOf: {},
  collapsed: [],

  active: () => {
    const { documents, activeId } = get();
    return documents.find((d) => d.id === activeId) ?? null;
  },

  items: () => {
    const { documents, proteins, notes } = get();
    return [...documents, ...proteins, ...notes];
  },

  activeItem: () => {
    const { activeId } = get();
    return get().items().find((i) => i.id === activeId) ?? null;
  },

  activeProtein: () => {
    const { proteins, activeId } = get();
    return proteins.find((p) => p.id === activeId) ?? null;
  },

  activeNote: () => {
    const { notes, activeId } = get();
    return notes.find((n) => n.id === activeId) ?? null;
  },

  cutSites: () => {
    const doc = get().active();
    if (!doc || !get().showEnzymes) return [];
    return findCutSites(doc, get().enzymeSet);
  },

  openDocument: (doc) =>
    set((s) => ({ documents: [...s.documents, doc], activeId: doc.id, selection: null, cursor: null })),

  openFromText: (name, text) => {
    // A file from elsewhere should not be able to wedge the app by being huge.
    if (text.length > MAX_FILE_CHARACTERS) {
      set({ statusMessage: `${name} is too large to open (over ${MAX_FILE_CHARACTERS / 1e6} million characters).` });
      return 0;
    }
    const trimmed = text.trimStart();
    const parsed = trimmed.startsWith('>') ? parseFasta(text) : parseGenBank(text);
    const docs = parsed.length > 0 ? parsed : [{ ...emptySequence(name), id: newId('seq') }];
    set((s) => ({
      documents: [...s.documents, ...docs],
      activeId: docs[docs.length - 1]?.id ?? s.activeId,
      selection: null, cursor: null,
    }));
    return docs.length;
  },

  importTree:(name,parentId,rows)=>set(s=>{
    const root={id:newId('folder'),name,parentId};
    const folders=[...s.folders,root],folderOf={...s.folderOf};
    const documents=[...s.documents],proteins=[...s.proteins],notes=[...s.notes];
    const created=new Map<string,string>();
    const closedTabs=[...s.closedTabs];
    for(const row of rows){
      let id=root.id;
      for(const part of row.path.split('/').slice(0,-1)){
        const key=id+'/'+part;
        let child=created.get(key);
        if(!child){
          child=newId('folder');
          folders.push({id:child,name:part,parentId:id});
          created.set(key,child);
        }
        id=child;
      }
      for(const record of row.records){
        folderOf[record.id]=id;
        closedTabs.push(record.id);
        if(record.kind==='notebook')notes.push(record);
        else if(record.kind==='protein')proteins.push(record);
        else documents.push(record);
      }
    }
    return {folders,folderOf,documents,proteins,notes,closedTabs,sidebarOpen:true,
      collapsed:s.collapsed.filter(id=>id!==parentId)};
  }),

  addImported: (dna, proteins) => {
    const count = dna.length + proteins.length;
    if (count === 0) return 0;
    const last = proteins[proteins.length - 1] ?? dna[dna.length - 1]!;
    set((s) => ({
      documents: [...s.documents, ...dna],
      proteins: [...s.proteins, ...proteins],
      ...(s.destinationId?{destinationId:null,folderOf:{...s.folderOf,...Object.fromEntries([...dna,...proteins].map(item=>[item.id,s.destinationId!]))}}:{}),
      activeId: last.id,
      view: last.kind === 'protein' ? 'protein' : 'sequence',
      selection: null, cursor: null,
    }));
    return count;
  },

  createSequence: (name, molecule, seq = '') => {
    const doc: DnaSequence = {
      ...emptySequence(name),
      id: newId('seq'),
      seq: molecule==='rna' ? seq.replaceAll('T','U') : seq,
      molecule,
      topology: molecule === 'plasmid' ? 'circular' : 'linear',
      history: [{
        id: newId('step'),
        kind: 'created',
        description: `Created as ${molecule === 'plasmid' ? 'a plasmid' : molecule === 'oligo' ? 'an oligo' : molecule==='rna' ? 'RNA' : molecule==='part' ? 'a part' : 'linear DNA'}.`,
        at: new Date().toISOString(),
      }],
    };
    set((s) => ({
      documents: [...s.documents, doc], activeId: doc.id, selection: null, cursor: null, view: 'sequence',
      destinationId:null,folderOf: inheritFolder(s, doc.id),
    }));
    return doc;
  },

  createProtein: (protein) => {
    const made: ProteinSequence = {
      features: [],
      history: [],
      ...protein,
      id: newId('prot'),
      kind: 'protein',
    };
    set((s) => ({
      proteins: [...s.proteins, made], activeId: made.id, selection: null, cursor: null, view: 'protein',
      destinationId:null,folderOf: inheritFolder(s, made.id),
    }));
    return made;
  },

  createNote: (name, text = '', links = []) => {
    const now = new Date().toISOString();
    const entry: NotebookEntry = {
      id: newId('note'),
      kind: 'notebook',
      name,
      blocks: [
        {id:newId('block'),kind:'date',date:new Date(Date.now()-new Date().getTimezoneOffset()*60000).toISOString().slice(0,10)},
        {id:newId('block'),kind:'text',text},
      ],
      links,
      createdAt: now,
      updatedAt: now,
    };
    set((s) => ({
      notes: [...s.notes, entry], activeId: entry.id, selection: null, cursor: null, view: 'entry',
      destinationId:null,folderOf: inheritFolder(s, entry.id),
    }));
    return entry;
  },

  updateProtein: (id, change) => {
    run = `edit:${id}`;
    set((s) => ({ proteins: s.proteins.map((p) => (p.id === id ? change(p) : p)) }));
  },

  updateNote: (id, change) => {
    run = `edit:${id}`;
    set((s) => ({
      notes: s.notes.map((n) => (n.id === id ? { ...change(n), updatedAt: new Date().toISOString() } : n)),
    }));
  },

  closeItem: id=>{
    const state=get();
    const closedTabs=[...state.closedTabs,id];
    if(id!==state.activeId){set({closedTabs});return;}
    const next=state.items().filter(item=>!closedTabs.includes(item.id)).at(-1);
    set({closedTabs,activeId:next?.id??null,selection:null,cursor:null,panel:null,
      view:next?.kind==='protein'?'protein':next?.kind==='notebook'?'entry':'sequence'});
  },

  closeDocument: (id) =>
    set((s) => {
      const documents = s.documents.filter((d) => d.id !== id);
      const left: Item[] = [...documents, ...s.proteins, ...s.notes];
      return {
        documents,
        activeId: s.activeId === id ? left[left.length - 1]?.id ?? null : s.activeId,
      };
    }),

  setActive: (id) =>
    set((s) => {
      // Each kind of item has its own views, so landing on one that does not
      // exist for this item would show nothing at all.
      const kind: keyof typeof VIEWS_BY_KIND = s.proteins.some((p) => p.id === id)
        ? 'protein'
        : s.notes.some((n) => n.id === id)
          ? 'notebook'
          : 'dna';
      const views: readonly ViewTab[] = VIEWS_BY_KIND[kind];
      return { destinationId:null,closedTabs:s.closedTabs.includes(id)?s.closedTabs.filter(tab=>tab!==id):s.closedTabs,activeId: id, selection: null, cursor: null, view: views.includes(s.view) ? s.view : (views[0] as ViewTab) };
    }),
  setView: (view) => set({ view }),
  setPanel: (panel) => set((s) => ({ panel: s.panel === panel ? null : panel })),
  select: (target, extend = false) => {
    const { activeId, selection: current, cursor } = get();
    let selection = target;
    if (target && extend && current) {
      const first = regionAnchor && regionAnchor.doc === activeId && regionAnchor.last === current
        ? regionAnchor.first : current;
      selection = {
        start: Math.min(first.start, target.start),
        end: Math.max(first.end, target.end),
        strand: first.strand === target.strand ? first.strand : 1,
      };
      regionAnchor = { doc: activeId, first, last: selection };
    } else {
      regionAnchor = null;
    }
    set({ selection, cursor: selection?.end ?? cursor });
    return selection;
  },

  update: (id, change) => {
    run = `edit:${id}`;
    set((s) => ({ documents: s.documents.map((d) => (d.id === id ? change(d) : d)) }));
  },

  addFeature: (feature) => {
    const doc = get().active();
    if (!doc) return;
    get().update(doc.id, (d) => ({ ...d, features: [...d.features, { ...feature, id: newId('feat') }] }));
  },

  deleteTranslation: featureId => {
    const doc = get().active();
    if (!doc || !doc.features.some(f => f.id === featureId && !f.translationDeleted)) return;
    // Use a distinct undo step, even immediately after creating a feature.
    set(state => ({documents:state.documents.map(d=>d.id!==doc.id?d:{
      ...d, features:d.features.map(f=>f.id===featureId?{...f,translationDeleted:true}:f),
    })}));
  },

  removeFeature: (featureId) => {
    const doc = get().active();
    if (!doc) return;
    get().update(doc.id, (d) => ({ ...d, features: d.features.filter((f) => f.id !== featureId) }));
  },

  attachPrimers: (rows,repositoryId) => {
    const doc = get().active();
    if (!doc || !rows.length) return;
    const saved = new Map(get().oligos.filter(p=>p.repositoryId===repositoryId).map(p => [p.sequence,p]));
    const attached = new Set(doc.primers.map(p => p.sequence));
    const additions: Primer[] = [];
    const fresh: Primer[] = [];
    for (const row of rows) {
      if (!row.sequence || attached.has(row.sequence)) continue;
      let oligo = saved.get(row.sequence);
      if (!oligo) {
        const id = newId('oligo');
        oligo = {...row,repositoryId,pairId:undefined,site:undefined,id,oligoId:id,addedAt:new Date().toISOString()};
        fresh.push(oligo);
        saved.set(row.sequence,oligo);
      }
      additions.push({...oligo,pairId:row.pairId,site:row.site,overhang:row.overhang??oligo.overhang,id:newId('primer'),oligoId:oligo.id});
      attached.add(row.sequence);
    }
    if (!additions.length) return;
    set(s=>({
      oligos:fresh.length ? [...s.oligos,...fresh] : s.oligos,
      documents:s.documents.map(d=>d.id===doc.id ? {...d,primers:[...d.primers,...additions]} : d),
    }));
  },

  addPrimer: (primer) => {
    const doc = get().active();
    if (!doc) return;
    get().update(doc.id, (d) => ({ ...d, primers: [...d.primers, { ...primer, id: newId('primer') }] }));
  },

  removePrimer: (primerId) => {
    const doc = get().active();
    if (!doc) return;
    get().update(doc.id, (d) => ({ ...d, primers: d.primers.filter((p) => p.id !== primerId) }));
  },

  setEnzymeSet: (enzymes) => set({ enzymeSet: enzymes }),
  toggleShowEnzymes: () => set((s) => ({ showEnzymes: !s.showEnzymes })),
  toggleUniqueCutters: () => set((s) => ({ onlyUniqueCutters: !s.onlyUniqueCutters })),
  toggleShowFrames: () => set((s) => ({ showFrames: !s.showFrames })),
  toggleTheme: () => set((s) => ({ theme: s.theme === 'light' ? 'dark' : 'light' })),
  setPaletteOpen: (open) => set({ paletteOpen: open }),
  say: (message) => set({ statusMessage: message }),

  undo: () => {
    if (!undo()) {
      get().say('Nothing to undo.');
      return;
    }
    set({ statusMessage: 'Undone.' });
  },

  redo: () => {
    if (!redo()) {
      get().say('Nothing to redo.');
      return;
    }
    set({ statusMessage: 'Redone.' });
  },

  canUndo: () => past.length > 0,
  canRedo: () => future.length > 0,

  addOligos: (primers) =>
    set((s) => {
      // The same oligo ordered twice is one oligo, so match on the bases.
      const key=(p:Primer)=>JSON.stringify([p.repositoryId,p.sequence]);
      const have = new Set(s.oligos.map(key));
      const now = new Date().toISOString();
      const fresh = primers
        .filter(p=>{if(have.has(key(p)))return false;have.add(key(p));return true;})
        .map((p) => ({ ...p, oligoId: p.id, addedAt: p.addedAt ?? now }));
      return { oligos: [...s.oligos, ...fresh] };
    }),

  arrangeOligos: (ids,manual) => set(s=>{
    const selected=new Set(ids);
    const rows=s.oligos.filter(row=>selected.has(row.id));
    if(!rows.length||rows.length!==ids.length||selected.size!==ids.length||
      rows.some(row=>row.repositoryId!==rows[0]!.repositoryId))return s;
    const byId=new Map(rows.map(row=>[row.id,row]));
    let next=0;
    return {oligos:s.oligos.map(row=>selected.has(row.id)
      ? {...byId.get(ids[next++]!)!,manualOrder:manual||undefined} : row)};
  }),

  // Only an explicit duplicate may bypass the importer's sequence deduplication.
  duplicateOligo: id=>set(s=>{
    const original=s.oligos.find(p=>p.id===id);
    if(!original)return s;
    const names=new Set(s.oligos.filter(p=>p.repositoryId===original.repositoryId).map(p=>p.name));
    let name=original.name+' copy';
    for(let n=2;names.has(name);n++)name=original.name+' copy '+n;
    const copyId=newId('oligo');
    const copy={...original,id:copyId,oligoId:copyId,name,site:undefined,pairId:undefined,addedAt:new Date().toISOString()};
    return {oligos:s.oligos.flatMap(p=>p===original?[p,copy]:[p])};
  }),

  removeOligo: id=>set(s=>({
    oligos:s.oligos.filter(p=>p.id!==id),
    documents:s.documents.map(d=>d.primers.some(p=>p.oligoId===id)
      ? {...d,primers:d.primers.map(p=>p.oligoId===id?{...p,oligoId:undefined,repositoryId:undefined}:p)} : d),
  })),

  updateMetadata: changes=>set(s=>({
    oligos:s.oligos.map(p=>changes.has(p.id)?{...p,...changes.get(p.id)}:p),
    documents:s.documents.map(d=>d.primers.some(p=>p.oligoId&&changes.has(p.oligoId))
      ? {...d,primers:d.primers.map(p=>p.oligoId&&changes.has(p.oligoId)?{...p,...changes.get(p.oligoId)}:p)}:d)
  })),
  updateOligo: (id, changes) =>
    set((s) => ({
      oligos: s.oligos.map((o) => (o.id === id ? { ...o, ...changes } : o)),
      documents: s.documents.map((d) => {
        if (!d.primers.some((p) => p.oligoId === id)) return d;
        return { ...d, primers: d.primers.map((p) => (p.oligoId === id ? { ...p, ...changes } : p)) };
      }),
    })),

  usePrimerHere: (oligoId,documentId) => {
    const doc = documentId ? get().documents.find(d=>d.id===documentId) : get().active();
    const oligo = get().oligos.find((o) => o.id === oligoId);
    if (!doc || !oligo) return;
    if (doc.primers.some((p) => p.oligoId === oligoId)) return;
    get().update(doc.id, (d) => ({
      ...d,
      primers: [...d.primers, { ...oligo, id: newId('primer'), oligoId }],
    }));
    get().say(`${oligo.name} is on ${doc.name}.`);
  },

  destinationId:null,
  selectFolder:id=>set(s=>({destinationId:id,collapsed:s.collapsed.filter(key=>key!==id)})),
  renameItem:(id,name)=>set(s=>{
    if(s.notes.some(n=>n.id===id))return {notes:s.notes.map(n=>n.id===id?{...n,name,updatedAt:new Date().toISOString()}:n)};
    if(s.proteins.some(p=>p.id===id))return {proteins:s.proteins.map(p=>p.id===id?{...p,name}:p)};
    return {documents:s.documents.map(d=>d.id===id?{...d,name}:d)};
  }),
  createFolder: (name, parentId = null,project=false) => {
    const folder: Folder = { id: newId('folder'), name, parentId,...(project?{project:true}:{}) };
    set((s) => ({ folders: [...s.folders, folder],destinationId:folder.id,sidebarOpen:true,
      collapsed:s.collapsed.filter(key=>key!==parentId) }));
    return folder;
  },

  assignPrimerFolder:(projectId,folderId)=>set(s=>{
    if(folderId&&!s.folders.some(f=>f.id===folderId))return s;
    return {folders:s.folders.map(f=>f.project&&f.id===projectId?{...f,primerFolderId:folderId}:f)};
  }),
  renameFolder: (id, name) =>
    set((s) => ({ folders: s.folders.map((f) => (f.id === id ? { ...f, name } : f)) })),

  removeFolder: (id) =>
    set((s) => {
      if(s.folders.some(f=>f.id!==id&&f.primerFolderId===id)){
        return {statusMessage:'Assign another primer directory to the linked project before removing this folder.'};
      }
      if(s.oligos.some(o=>o.repositoryId===id)){
        return {statusMessage:'Move or remove the saved primers before removing this directory.'};
      }
      // Anything inside moves up to where the folder was, rather than vanishing.
      const folder = s.folders.find((f) => f.id === id);
      const parentId = folder?.parentId ?? null;
      const folderOf = { ...s.folderOf };
      for (const [itemId, where] of Object.entries(folderOf)) {
        if (where === id) {
          if (parentId === null) delete folderOf[itemId];
          else folderOf[itemId] = parentId;
        }
      }
      return {
        destinationId:s.destinationId===id?parentId:s.destinationId,
        folders: s.folders.filter((f) => f.id !== id).map((f) => (f.parentId === id ? { ...f, parentId } : f)),
        folderOf,
      };
    }),

  moveItem: (itemId, folderId) =>
    set((s) => {
      const folderOf = { ...s.folderOf };
      if (folderId === null) delete folderOf[itemId];
      else folderOf[itemId] = folderId;
      return { folderOf,destinationId:null,collapsed:s.collapsed.filter(k=>k!==folderId) };
    }),

  toggleFolder: (id) =>
    set((s) => ({
      collapsed: s.collapsed.includes(id) ? s.collapsed.filter((c) => c !== id) : [...s.collapsed, id],
    })),

  addAlignment: (alignment) =>
    set((state) => ({
      alignments: [alignment, ...state.alignments],
      activeAlignmentId: alignment.id,
      panel: 'alignments',
    })),

  removeAlignment: (id) =>
    set((state) => {
      const left = state.alignments.filter((a) => a.id !== id);
      return {
        alignments: left,
        activeAlignmentId: state.activeAlignmentId === id ? (left[0]?.id ?? null) : state.activeAlignmentId,
      };
    }),

  setActiveAlignment: (id) => set({ activeAlignmentId: id }),

  describeRun: (id, name, runAt) =>
    set((state) => ({
      alignments: state.alignments.map((a) =>
        a.id === id ? { ...a, name, ...(runAt === undefined || runAt === '' ? { runAt: undefined } : { runAt }) } : a),
    })),

  replaceBases: (start, end, bases) => {
    const doc = get().active();
    if (!doc) return;
    get().update(doc.id, (d) => replaceRange(d, start, end, bases));
    rawSet({selection:null,cursor:Math.min(start-Math.max(0,end-doc.seq.length)+bases.length,get().active()?.seq.length??0)});
    get().say(start === end
      ? `Inserted ${bases.length} bases at ${start + 1}.`
      : `Replaced bases ${start + 1}\u2013${end>doc.seq.length?end-doc.seq.length:end}.`);
  },

  placeCursor: (position) => set({ cursor: position, selection: null }),

  applyCursorEdit:(id,at,value)=>{
    const doc=get().active();
    if(!doc || doc.id!==id || at<0 || at>doc.seq.length)return;
    if(typeof value==='number' && (doc.topology!=='circular'||!Number.isInteger(value)||value<1||value>doc.seq.length))return;
    const updated=typeof value==='number'?setOrigin(doc,at-(value-1)):replaceRange(doc,at,at,value);
    set(s=>({documents:s.documents.map(d=>d.id===id?updated:d),selection:null,
      cursor:typeof value==='number'?value-1:at+value.length}));
  },
  typeBases: (bases) => {
    const doc = get().active();
    if (!doc || bases === '') return;
    const { selection, cursor } = get();
    const start = selection ? selection.start : Math.min(cursor ?? doc.seq.length, doc.seq.length);
    const end = selection ? selection.end : start;
    get().update(doc.id, (d) => replaceRange(d, start, end, bases));
    rawSet({ selection: null, cursor: start-Math.max(0,end-doc.seq.length)+bases.length });
    if (bases.length > 1 || selection) {
      get().say(selection
        ? `Replaced ${formatCount(end - start)} with ${formatCount(bases.length)}.`
        : `Pasted ${formatCount(bases.length)} at ${start + 1}.`);
    }
  },

  deleteAtCursor: (direction) => {
    const doc = get().active();
    if (!doc) return;
    const { selection, cursor } = get();
    if (selection) {
      get().update(doc.id, (d) => deleteRange(d, selection.start, selection.end));
      rawSet({ selection: null, cursor: selection.start-Math.max(0,selection.end-doc.seq.length) });
      get().say(`Deleted ${formatCount(selection.end - selection.start)}.`);
      return;
    }
    if (cursor === null) return;
    const at = Math.min(cursor, doc.seq.length);
    const [start, end] = direction === 'backward' ? [at - 1, at] : [at, at + 1];
    if (start < 0 || end > doc.seq.length) return;
    get().update(doc.id, (d) => deleteRange(d, start, end));
    rawSet({ cursor: start });
  },

  deleteSelection: () => {
    const doc = get().active();
    const selection = get().selection;
    if (!doc || !selection) return;
    const removed = selection.end - selection.start;
    get().update(doc.id, (d) => deleteRange(d, selection.start, selection.end));
    rawSet({selection:null});
    get().say(`Deleted ${removed} bases.`);
  },

  copyItem: (sourceId, name, folder, version) => {
    const source = version ?? get().items().find(item=>item.id===sourceId);
    if (!source) return;
    const destination = folder === undefined ? get().folderOf[source.id] : folder;
    const names = new Set(get().items().filter(i=>get().folderOf[i.id]===(destination??undefined)).map(i=>i.name));
    const base = name?.trim() || source.name+' copy';
    let title = base;
    for (let i=2; names.has(title); i++) title = base+' '+i;
    const now = new Date().toISOString();
    const copy: Item = source.kind==='notebook'
      ? {...structuredClone(source),id:newId('note'),name:title,createdAt:now,updatedAt:now}
      : source.kind==='protein'
        ? {...structuredClone(source),id:newId('prot'),name:title}
        : duplicate(source,title);
    set(s=>({
      ...(copy.kind==='notebook' ? {notes:[...s.notes,copy],view:'entry' as const}
        : copy.kind==='protein' ? {proteins:[...s.proteins,copy],view:'protein' as const}
        : {documents:[...s.documents,copy],view:'sequence' as const}),
      destinationId:null,collapsed:s.collapsed.filter(k=>k!==destination),activeId:copy.id, selection:null, cursor:null,
      folderOf: destination ? {...s.folderOf,[copy.id]:destination} : s.folderOf,
    }));
    get().say('Created '+title+'.');
  },

  reverseComplementActive: () => {
    const doc = get().active();
    if (!doc) return;
    get().update(doc.id, reverseComplementRecord);
    get().say(`Reverse complemented ${doc.name}.`);
  },

  setOriginHere: () => {
    const doc = get().active();
    const selection = get().selection;
    if (!doc || !selection) return;
    get().update(doc.id, (d) => setOrigin(d, selection.start));
    rawSet({selection:null});
    get().say(`Origin moved to base ${selection.start + 1}.`);
  },

  toggleTopology: () => {
    const doc = get().active();
    if (!doc) return;
    const next = doc.topology === 'circular' ? 'linear' : 'circular';
    get().update(doc.id, (d) => setTopology(d, next));
    get().say(`${doc.name} is now ${next}.`);
  },
});
});
