import {uniqueCutters} from './core/enzymes';
import {annotationDisplay} from './ui/annotationDisplay';
import {useExplorer,workspace,WorkspaceDialogs,SmartFolders,Companion,layout} from './ui/Workspace';
import {archiveWorkspace,copyPath,revealOnDisk} from './ui/Portable';
import { Glyph } from './ui/Glyph';
import {useMacMenu} from './ui/macMenu';
import {usePreferences} from './ui/Settings';
import {IconHints} from './ui/IconHints';
import {RepositoryContext} from './ui/RepositoryContext';
import {CopyNotice,copied} from './ui/CopyNotice';
import {ExplorerDialog,type ExplorerAction} from './ui/ExplorerDialogs';
import {droppedFiles} from './ui/FileDrop';
import {Launcher,type Group} from './ui/Launcher';
import {BulkImport} from './ui/BulkImport';
import {PrimerCard} from './ui/PrimerCard';
import {Versions,manualSave} from './ui/Versions';
import { ProjectLocation } from './ui/ProjectLocation';
import { readRecord,repositoryPath } from './ui/projectFiles';
import {serializeRecord} from './core/recordFile';
import { ActionMenu, type Action } from './ui/ActionMenu';
import { AttachDialog } from './ui/PrimerReview';
import Visibility, { type Tracks } from './ui/Visibility';
import { readNote, saveNote } from './ui/noteFile';
import Modal, { DialogNavigation,buttonClass,primaryButtonClass } from './ui/Modal';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { toFasta } from './core/fasta';
import { toGenBank } from './core/genbank';
import { reverseComplement, subsequence, translate } from './core/sequence';
import { featureColor, isNotebook, isProtein, type DnaSequence, type Feature, type Item, type ProteinSequence, type Strand } from './core/types';
import { PANEL_TABS, useStore, VIEWS_BY_KIND, type PanelTab, type ViewTab } from './state/store';
import AlignmentView from './ui/AlignmentView';
import CommandPalette from './ui/CommandPalette';
import MenuBar from './ui/MenuBar';
import PlasmidMap from './ui/PlasmidMap';
import FileTree from './ui/FileTree';
import Provenance from './ui/Provenance';
import SearchPanel from './ui/SearchPanel';
import LinearMap from './ui/LinearMap';
import SequenceView from './ui/SequenceView';
import { EnzymesTable, FeaturesTable, HistoryList, PrimersTable, SelectionBar } from './ui/Tables';
import { buildMenus, matchesShortcut, type Menu } from './ui/commands';
import { demoPlasmid } from './ui/demo';
import {
  AddFeatureDialog, AddPrimerDialog, DesignPrimersDialog, DetectFeaturesDialog, EditBasesDialog, EnzymeSetDialog,
  AssemblyDialog, CodonDialog, CompareDialog, CrisprDialog, GelDialog, OrfDialog,
  RestrictionCloneDialog, SangerDialog,
} from './ui/dialogs';
import { newId } from './core/sequence';
import {
  CompositionView, HistoryButtons, ImportDialog, type NewItemKind, NewItemDialog, NotebookView, PasteBasesDialog,
  ProteinView, TranslateDialog,
} from './ui/items';
import { cleanPastedBases, asForm, SEQUENCE_FORM_LABELS } from './core/edit';
import { oligosToCsv } from './core/oligos';
import { alignReadsToTemplate } from './core/msa';
import { isAb1, parseRead, type SangerRead } from './core/sanger';
import { importFile, OPENABLE_EXTENSIONS } from './core/formats';
import { ImportOligosDialog, PrimerLibrary, PrimerWizard } from './ui/primers';
import { formatBases } from './ui/geometry';

type DialogKind =
  | 'coding' | 'attach' | 'feature' | 'primer' | 'design' | 'detect' | 'orfs' | 'gel' | 'enzymes' | 'clone' | 'sanger'
  | 'compare' | 'crispr' | 'gibson' | 'goldenGate' | 'codon' | 'new' | 'translate' | 'insert'
  | 'replace' | 'import' | 'wizard' | 'oligos' | null;

const VIEW_LABELS: Record<ViewTab, string> = {
  sequence: 'Sequence map',
  linear: 'Linear map',
  map: 'Plasmid',
  split: 'Split',
  protein: 'Protein',
  composition: 'Composition',
  entry: 'Entry',
};

const PANEL_LABELS: Record<PanelTab, string> = {
  features: 'Annotations',
  primers: 'Primers',
  enzymes: 'Enzymes',
  alignments: 'Alignments',
  history: 'History',
  export: 'Export files',
};

export default function App() {
  const store = useStore();
  const doc = store.active();
  const item = store.activeItem();
  const protein = store.activeProtein();
  const note = store.activeNote();
  const {tracks,linearSplit,toggleTrack,sidebarOpen,searchOpen}=store;
  const {hidden,keys,count}=useMemo(()=>annotationDisplay(doc,store.hidden),[doc,store.hidden]);
  const togglePrimerFeatures=()=>store.toggleHidden(keys.filter(key=>hidden.has(key)===(count>0)));
  const displayed = useMemo(()=>doc && hidden.size ? {...doc,features:doc.features.filter(f=>!hidden.has(doc.id+'/'+f.id))} : item,[doc,item,hidden]);
  const viewTracks = useMemo(()=>({...tracks,hiddenTranslations:hidden}),[tracks,hidden]);
  const [dialog, setDialog] = useState<DialogKind>(null);
  const [popup,setPopup]=useState<{x:number;y:number;label:string;actions:Action[];trigger?:HTMLElement}|null>(null);
  const [launcher,setLauncher]=useState<HTMLElement|null>(null);
  const [guide,setGuide]=useState(false);
  const [bulk,setBulk]=useState<File[]|null>(null);
  const [overZip,setOverZip]=useState(false);
  const [historyItem,setHistoryItem]=useState<Item|null>(null);
  const [translationStrand,setTranslationStrand]=useState<Strand|null>(null);
  const [explorer,setExplorer]=useState<ExplorerAction|null>(null);
  const [workspacePath,setWorkspacePath]=useState('');
  const [repositoryOpen,setRepositoryOpen]=useState(false);
  useEffect(()=>setRepositoryOpen(false),[store.activeId]);
  useEffect(()=>{if(store.panel==='primers')setRepositoryOpen(false);},[store.panel]);
  const [importText,setImportText]=useState('');
  const [assignment,setAssignment]=useState<{projectId:string;directory:string}|null>(null);
  const assigning=store.folders.find(f=>f.project&&f.id===assignment?.projectId);
  const foldersById=useMemo(()=>new Map(store.folders.map(f=>[f.id,f])),[store.folders]);
  const activeProject=useMemo(()=>{
    let folder=foldersById.get((item&&store.folderOf[item.id])||store.destinationId||'');
    const seen=new Set<string>();
    while(folder&&!folder.project&&folder.parentId&&!seen.has(folder.id)){
      seen.add(folder.id);
      folder=foldersById.get(folder.parentId);
    }
    return folder?.project?folder:undefined;
  },[item,store.folderOf,store.destinationId,foldersById]);
  const [scope,setScope]=useState<string|null>(null);
  useEffect(()=>setScope(null),[activeProject?.id,activeProject?.primerFolderId]);
  useEffect(()=>{if(!repositoryOpen)setScope(null);},[repositoryOpen]);
  const projects=useMemo(()=>{
    const used=new Set([...store.oligos.map(p=>p.repositoryId),...store.folders.map(f=>f.primerFolderId)]);
    return store.folders.filter(f=>f.project||used.has(f.id));
  },[store.folders,store.oligos]);
  const repositoryId=foldersById.get(scope??activeProject?.primerFolderId??'')?.id;
  function openRepository(directory?:string){
    setScope(directory??'');
    if(store.panel==='primers')store.setPanel(null);
    setRepositoryOpen(true);
  }
  function directoryLabel(id:string){
    const names:string[]=[];
    const seen=new Set<string>();
    let folder=foldersById.get(id);
    while(folder&&!seen.has(folder.id)){
      names.unshift(folder.name);
      seen.add(folder.id);
      folder=foldersById.get(folder.parentId??'');
    }
    return names.join(' / ');
  }
  const saved=useMemo(()=>store.oligos.filter(p=>p.repositoryId===repositoryId),[store.oligos,repositoryId]);
  const csvPath=useMemo(()=>repositoryPath(store,repositoryId),[store.folders,repositoryId]);
  const folderTrigger=useRef<HTMLButtonElement>(null);
  const chooseFolder=()=>folderTrigger.current?.click();
  const newProject=()=>setExplorer({kind:'project'});
  const [draft,setDraft]=useState<{kind:NewItemKind;text:string}|null>(null);
  const [filter, setFilter] = useState('');
  useEffect(() => {
    const narrow = matchMedia('(max-width: 959px)');
    const collapse = () => {
      if (narrow.matches) {
        useStore.setState({sidebarOpen:false});
        useStore.setState({panel:null});
      }
    };
    collapse();
    narrow.addEventListener('change',collapse);
    return () => narrow.removeEventListener('change',collapse);
  },[]);
  /** Which way the primer being created points. */
  const [primerStrand, setPrimerStrand] = useState<Strand>(1);
  /** A change to the bases waiting to be confirmed. */
  const [pendingEdit, setPendingEdit] = useState<
    { mode: 'insert' | 'replace' | 'delete' | 'cut'; start: number; end: number; initial: string } | null
  >(null);
  const createPrimer = useCallback((strand: Strand) => {
    setPrimerStrand(strand);
    setDialog('primer');
  }, []);
  const fileInput = useRef<HTMLInputElement>(null);

  /** Open sequence files of any format Ligate reads, and say what happened. */
  const openFiles = useCallback(async (files: File[]) => {
    let opened = 0, openedNotes = 0;
    const problems: string[] = [];
    for (const file of files) {
      if (/\.ligate$/i.test(file.name)) {
        try {
          const record=readRecord(await file.text());
          if(record.kind==='notebook') throw Error();
          if(record.kind==='protein') store.createProtein(record);
          else store.openDocument({...record,id:newId('seq')});
          opened++;
        } catch {problems.push('Could not open '+file.name);}
        continue;
      }
      if (/\.ligatenote$/i.test(file.name)) {
        try {
          const saved = readNote(await file.text());
          const fresh = store.createNote(saved.name);
          store.updateNote(fresh.id, () => ({...saved,id:fresh.id}));
          openedNotes++;
        } catch { problems.push('Could not open note '+file.name); }
        continue;
      }
      const result = await importFile(file.name, new Uint8Array(await file.arrayBuffer()));
      opened += store.addImported(result.dna, result.proteins);
      problems.push(...result.problems);
    }
    const parts: string[] = [];
    if (opened > 0) parts.push(`Opened ${opened} sequence${opened === 1 ? '' : 's'}.`);
    if (openedNotes) parts.push(`Opened ${openedNotes} note${openedNotes === 1 ? "" : "s"}.`);
    if (problems.length > 0) parts.push(problems.slice(0, 2).join(' ') + (problems.length > 2 ? ` (${problems.length - 2} more not shown.)` : ''));
    store.say(parts.join(' ') || 'Nothing to open.');
  }, [store]);

  // Open pUC19 example on first run so every view has something to show.
  useEffect(() => {
    const store = useStore.getState();
    if (store.items().length === 0) {
      const folder = {id:newId('folder'),name:'Example project',parentId:null,project:true};
      const demo = demoPlasmid();
      store.loadProject({documents:[demo],folders:[folder],folderOf:{[demo.id]:folder.id},
        notes:[],proteins:[],oligos:[],alignments:[]});
    }
  }, []);

  useEffect(() => {
    document.documentElement.classList.toggle('dark', store.theme === 'dark');
  }, [store.theme]);

  const selectedText = useMemo(
    () => (doc && store.selection ? subsequence(doc, store.selection.start, store.selection.end) : ''),
    [doc, store.selection],
  );

  const copy = useCallback((text: string, what: string) => {
    if(!text)return;
    if(!navigator.clipboard)return store.say('Clipboard unavailable.');
    void navigator.clipboard.writeText(text).then(()=>copied(text),()=>store.say('Could not copy '+what+'.'));
  }, [store]);

  const download = useCallback((text: string, filename: string) => {
    const url = URL.createObjectURL(new Blob([text], { type: 'text/plain' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    link.click();
    URL.revokeObjectURL(url);
    store.say(`Exported ${filename}.`);
  }, [store]);

  /**
   * Bases are never changed straight from a keystroke: what is being put in is
   * shown first and confirmed with Enter. A single
   * base removed at the cursor goes through without a box, since it is one
   * keystroke to undo.
   */
  const askBeforeTyping = useCallback((bases: string) => {
    const state = useStore.getState();
    const target = state.active();
    if (!target) return;
    const selection = state.selection;
    if (selection && selection.end > target.seq.length) {
      state.say('This selection crosses the origin. Re-index before editing it.');
      return;
    }
    const start = selection ? selection.start : Math.min(state.cursor ?? target.seq.length, target.seq.length);
    setPendingEdit({
      mode: selection ? 'replace' : 'insert',
      start,
      end: selection ? selection.end : start,
      initial: bases,
    });
  }, []);

  const askBeforeDeleting = useCallback((direction: 'backward' | 'forward' | 'cut') => {
    const state = useStore.getState();
    const target = state.active();
    if (!target) return;
    const selection = state.selection;
    if (selection && selection.end > target.seq.length) {
      state.say('This selection crosses the origin. Re-index before editing it.');
      return;
    }
    if (selection) {
      setPendingEdit({ mode: direction==='cut'?'cut':'delete', start: selection.start, end: selection.end, initial: '' });
      return;
    }
    if(direction!=='cut')state.deleteAtCursor(direction);
  }, []);

  const menus: Menu[] = useMemo(
    () =>
      buildMenus({
        hasDocument: doc !== null,
        hasSelection: store.selection !== null,
        isCircular: doc?.topology === 'circular',
        view: store.view,
        panel: store.panel,
        canUndo: store.canUndo(),
        canRedo: store.canRedo(),
        showEnzymes: store.showEnzymes,
        onlyUniqueCutters: store.onlyUniqueCutters,
        showFrames: store.showFrames,
        theme: store.theme,
        actions: {
          newItem: () => setDialog('new'),
          undo: store.undo,
          redo: store.redo,
          duplicateItem: () => {if(item)setExplorer({kind:'copy',item});},
          importSequences: () => setDialog('import'),
          insertBases: () => setDialog('insert'),
          replaceSelection: () => {
            if (doc && store.selection && store.selection.end > doc.seq.length) {
              store.say('This selection crosses the origin. Re-index before editing it.');
              return;
            }
            setDialog(store.selection ? 'replace' : 'insert');
          },
          deleteSelection: () => askBeforeDeleting('backward'),
          copyAs: (form) => copy(selectedText === '' ? '' : asForm(selectedText, form), SEQUENCE_FORM_LABELS[form].toLowerCase()),
          saveNote: note ? () => saveNote(note) : item?manualSave:undefined,
          newNotebookEntry: () => store.createNote('Untitled entry'),
          translateToProtein: () => setDialog('translate'),
          openFile: () => fileInput.current?.click(),
          closeTab: () => item && store.closeItem(item.id),
          exportFasta: () => doc && download(toFasta(doc), `${doc.name}.fasta`),
          exportGenBank: () => doc && download(toGenBank(doc), `${doc.name}.gb`),
          copySelection: () => copy(selectedText, `${formatBases(selectedText.length)} bases`),
          copyReverseComplement: () => copy(reverseComplement(selectedText), 'the reverse complement'),
          copyTranslation: () => copy(translate(selectedText), 'the translation'),
          selectAll: () => doc && store.select({ start: 0, end: doc.seq.length, strand: 1 }),
          setView: store.setView,
          setPanel: store.setPanel,
          toggleShowEnzymes: store.toggleShowEnzymes,
          toggleUniqueCutters: store.toggleUniqueCutters,
          toggleShowFrames: store.toggleShowFrames,
          toggleTheme: store.toggleTheme,
          reverseComplement: store.reverseComplementActive,
          setOrigin: store.setOriginHere,
          toggleTopology: store.toggleTopology,
          addFeatureFromSelection: () => setDialog('feature'),
          addPrimerFromSelection: () => createPrimer(1),
          designPrimers: () => setDialog('design'),
          primerWizard: () => setDialog('wizard'),
          attachPrimers: () => setDialog('attach'),
          importPrimers: () => setDialog('oligos'),
          exportPrimers: () => download(oligosToCsv(saved), 'primers.csv'),
          detectFeatures: () => setDialog('detect'),
          findOrfs: () => setDialog('orfs'),
          simulateGel: () => setDialog('gel'),
          alignReads: () => setDialog('sanger'),
          compareSequences: () => setDialog('compare'),
          designGuides: () => setDialog('crispr'),
          gibsonAssembly: () => setDialog('gibson'),
          goldenGateAssembly: () => setDialog('goldenGate'),
          optimizeCodons: () => setDialog('codon'),
          openPalette: () => store.setPaletteOpen(true),
          restrictionClone: () => setDialog('clone'),
          chooseEnzymeSet: () => setDialog('enzymes'),
        },
      }),
    [doc, item, store, saved, selectedText, copy, download, createPrimer, askBeforeDeleting],
  );

  const macMenu=useMacMenu(menus);

  // Option changes event.key on macOS. Use physical keys for these aliases.
  useEffect(()=>{
    function option(e:KeyboardEvent){
      if(!usePreferences.getState().shortcuts||!e.altKey||e.metaKey||e.ctrlKey||e.shiftKey||e.isComposing||e.repeat||e.defaultPrevented)return;
      if(!['KeyF','KeyC','KeyX','KeyV'].includes(e.code)||document.querySelector('dialog[open],[role="dialog"]'))return;
      const target=e.target as HTMLElement;
      if(e.code==='KeyF'){
        e.preventDefault();e.stopPropagation();
        setRepositoryOpen(false);
        store.setDisplay({searchOpen:true});
        requestAnimationFrame(()=>document.querySelector<HTMLInputElement>('[aria-label="Search everything"]')?.select());
        return;
      }
      if(!doc||target.isContentEditable||target.closest('input,select,textarea:not([data-seq-editor])'))return;
      if(e.code!=='KeyV'&&!selectedText)return;
      e.preventDefault();e.stopPropagation();
      const {selection,cursor}=store;
      const unchanged=()=>{
        const state=useStore.getState();
        return state.active()===doc && state.selection===selection && state.cursor===cursor;
      };
      const failed=()=>store.say('Clipboard unavailable. Use the standard Command or Ctrl shortcut.');
      if(e.code==='KeyX')return askBeforeDeleting('cut');
      if(!navigator.clipboard)return failed();
      if(e.code==='KeyV'){
        void navigator.clipboard.readText().then(raw=>{
          if(!unchanged())return;
          const {bases,rejected}=cleanPastedBases(raw);
          if(!bases||rejected)return store.say('No valid sequence to paste.');
          askBeforeTyping(bases);
        },failed);
      }else{
        void navigator.clipboard.writeText(selectedText).then(()=>{
          copied(selectedText);

        },failed);
      }
    }
    window.addEventListener('keydown',option,true);
    return ()=>window.removeEventListener('keydown',option,true);
  },[doc,selectedText,store,askBeforeTyping,askBeforeDeleting]);

  // Menu shortcuts, so the keyboard reaches everything the menus do.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      // The sequence editor's hidden text box keeps the menu shortcuts; it
      // handles copy, cut, paste and select-all itself.
      if (e.defaultPrevented) return;
      if (target?.closest('[aria-label="Primer spreadsheet"]') && (e.ctrlKey||e.metaKey) && e.key.toLowerCase()==='c') return;
      if (target?.isContentEditable) {
        if((e.metaKey||e.ctrlKey)&&e.key.toLowerCase()==='z'&&target.closest('.note-text')){
          e.preventDefault();
          if(e.shiftKey) store.redo(); else store.undo();
        }
        return;
      }
      if (target && /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName) && !target.dataset['seqEditor']) return;
      for (const menu of menus) {
        for (const item of menu.items) {
          if (item.shortcut && item.run && item.enabled !== false && matchesShortcut(e, item.shortcut)) {
            e.preventDefault();
            item.run();
            return;
          }
        }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [menus]);

  const viewTabs: ViewTab[] = useMemo(() => {
    if (protein) return [...VIEWS_BY_KIND.protein];
    if (note) return [...VIEWS_BY_KIND.notebook];
    return [...VIEWS_BY_KIND.dna];
  }, [protein, note]);

  function launch(e:React.MouseEvent<HTMLButtonElement>){
    setLauncher(launcher===e.currentTarget?null:e.currentTarget);
  }
  function creationGroups():Group[]{
    const make=(kind:NewItemKind,text='')=>()=>{setDraft({kind,text});setDialog('new');};
    const command=(name:string,run:()=>void)=>({name,run});
    const dialog=(name:string,kind:DialogKind)=>command(name,()=>setDialog(kind));
    const from=(strand:Strand)=>()=>{setTranslationStrand(strand);setDialog('translate');};
    const groups:Group[]=[
      {name:'Project',run:newProject,icon:'M3 7h18v14H3z M9 7V4h6v3 M3 12h18 M11 11h2v3h-2z',items:[
        command('New project',newProject),
        command('Import project files…',()=>setBulk([]))]},
      {name:'Notebook entry',icon:'M6 3h9l4 4v14H6z M14 3v6h5 M9 13h7 M9 17h5',run:make('notebook'),items:[
        command('New notebook entry',make('notebook')),command('Open entry file…',()=>fileInput.current?.click())]},
      {name:'Protocol',icon:'M4 4h16v16H4z M7 8h1m3 0h6M7 12h1m3 0h6M7 16h1m3 0h6',items:[
        command('Protocol entry',make('notebook','Purpose\n\nMaterials\n\nProcedure\n\nNotes'))]},
      {name:'DNA / RNA sequence',icon:'M6 2c0 10 12 10 12 20 M18 2c0 10-12 10-12 20 M7 5h10M9 9h6M9 15h6M7 19h10',items:[
        command('New plasmid',make('plasmid')),command('Open pUC19 example',()=>store.addImported([demoPlasmid()],[])),command('New linear DNA',make('linear')),command('New RNA',make('rna')),
        command('New part',make('part')),dialog('New DNA / RNA alignment','compare'),
        ...(doc?[dialog('Align sequencing reads','sanger')]:[]),command('Import sequence files…',()=>fileInput.current?.click())]},
      {name:'Protein / AA sequence',icon:'M3 17l6-9 6 8 6-9 M3 17h1 M9 8h1 M15 16h1 M21 7h1',run:make('protein'),items:[
        command('New AA sequence',make('protein')),...(doc?[command('Forward translation',from(1)),command('Reverse translation',from(-1))]:[]),
        command('Import protein file…',()=>fileInput.current?.click())]},
      {name:'Oligo',icon:'M3 7h18M5 7v10 M9 7v7M13 7v10M17 7v7M21 7v10',items:[
        command('New oligo',make('oligo')),dialog('Import primer sheet','oligos'),...(doc?[dialog('Attach from sheet','attach')]:[])]},
    ];
    if(doc)groups.push({name:'Assembly',icon:'M12 3a9 9 0 1 1-9 9 M3 7l4-4 M4 3h3v3',items:[
      dialog('Gibson','gibson'),dialog('Golden Gate','goldenGate'),dialog('Restriction','clone'),dialog('PCR','design')]},
      {name:'CRISPR',icon:'M3 12h18M12 3v18 M12 5a7 7 0 1 0 .01 0',items:[dialog('CRISPR','crispr')]});
    return groups;
  }

  function createMenu(trigger:HTMLElement) {
    if (popup?.trigger===trigger) {setPopup(null);return;}
    const rect=trigger.getBoundingClientRect();
    const disabled=!selectedText;
    const begin=(kind:NewItemKind,text='')=>{setDraft({kind,text});setDialog('new');};
    setPopup({label:'Create',trigger,x:rect.right-176,y:rect.bottom+4,actions:[
      {label:'Annotation',disabled,run:()=>setDialog('feature')},
      {label:'Primer',hint:disabled?'Select bases first.':undefined,children:[
        {label:'Forward',disabled,run:()=>createPrimer(1)},
        {label:'Reverse',disabled,run:()=>createPrimer(-1)},
        {label:'Attach from sheet…',run:()=>setDialog('attach')},
      ]},
      {label:'Translation',children:[
        {label:'Forward',disabled,run:()=>coding(1)},
        {label:'Reverse',disabled,run:()=>coding(-1)},
      ]},
      {label:'New AA sequence',children:[
        {label:'Forward',run:()=>{setTranslationStrand(1);setDialog('translate');}},
        {label:'Reverse',run:()=>{setTranslationStrand(-1);setDialog('translate');}},
        {label:'Blank protein',run:()=>begin('protein')},
      ]},
      {label:'New DNA',run:()=>begin('linear',selectedText)},
      {label:'New RNA',children:[
        {label:'From selection',disabled,run:()=>begin('rna',selectedText.replaceAll('T','U'))},
        {label:'Blank RNA',run:()=>begin('rna')},
      ]},
      {label:'New part',run:()=>begin('part',selectedText)},
    ]});
    function coding(strand:Strand) {
      if(store.selection)store.select({...store.selection,strand});
      setDialog('coding');
    }
  }

  const activePath=useMemo(()=>{
    if(!item)return '';
    const trail=[item.name];
    let id:string|undefined=store.folderOf[item.id];
    const seen=new Set<string>();
    while(id&&!seen.has(id)){
      seen.add(id);
      const folder=store.folders.find(f=>f.id===id);
      if(!folder)break;
      trail.unshift(folder.name);
      id=folder.parentId??undefined;
    }
    return trail.join(' / ');
  },[item,store.folders,store.folderOf]);

  const browser=useExplorer(workspacePath);
  const shell=workspace();
  const visibleItems = useMemo(() => {
    const needle = filter.trim().toLowerCase();
    return browser.visible.filter((i) => i.name.toLowerCase().includes(needle));
  }, [browser.visible, filter]);

  const csvLocation=(id?:string)=>{
    const file=id===repositoryId?csvPath:repositoryPath(store,id);
    return workspacePath?workspacePath+'/'+file:'Browser only · No local CSV';
  };
  const repositorySelector=<div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
    <select className="min-w-0 max-w-full bg-transparent py-1 font-medium" aria-label="Primer repository scope"
      value={repositoryId??''} onChange={e=>setScope(e.target.value)}>
      <option value="">Global · All projects in workspace</option>
      {projects.map(f=><option key={f.id} value={f.id}>{f.project?'Project':'Folder'} · {directoryLabel(f.id)}</option>)}
    </select>
    <span className="break-all text-[11px] opacity-70">{csvLocation(repositoryId)}</span>
  </div>;
  const repository=<div className="text-xs">
    <div className="px-3 pt-2">
      {repositorySelector}
      {!workspacePath&&<button className="text-[11px] underline" onClick={chooseFolder}>Set local workspace for {csvPath}</button>}
    </div>
                <PrimerLibrary key={repositoryId??'global'}
                  oligos={saved} scope={repositoryId??''}
                  destinations={[{id:'',name:'Global'},...projects.map(f=>({id:f.id,name:directoryLabel(f.id)}))]}
                  onArrange={store.arrangeOligos}
                  onAdd={(name, sequence, notes, fields) => store.addOligos([{ id: newId('oligo'), name, sequence,notes,fields,repositoryId,
                    manualOrder:saved.some(p=>p.manualOrder)||undefined }])}
                  onImportText={text=>{setImportText(text);setDialog('oligos');}}
                  onExport={()=>download(oligosToCsv(saved),'Primers.csv')}
                />
  </div>;

  return (
    <RepositoryContext.Provider value={{selector:repositorySelector,location:primer=>{
      const source=primer.oligoId?store.oligos.find(p=>p.id===primer.oligoId):undefined;
      if(!source&&primer.genbank)return 'GenBank · sequence only';
      if(!source)return 'Sequence only · '+(doc?.name??'');
      const name=source.repositoryId?projects.find(p=>p.id===source.repositoryId)?.name??'Unavailable project':'Global';
      return name+' · '+csvLocation(source.repositoryId);
    }}}>
    <div
      onPointerDownCapture={store.beginGesture}
      onKeyDownCapture={store.beginGesture}
      data-density={shell.layout.compact?'compact':'regular'}
      data-map-style={shell.layout.mapStyle}
      className="canvas-app flex h-full flex-col bg-white text-navy dark:bg-[#102420] dark:text-slate-100"
      onContextMenu={e=>{
        const elem=e.target as Element;
        const tab=elem.closest<HTMLElement>('[data-record-tab]');
        const file=elem.closest<HTMLElement>('[data-file-id]');
        const folderId=elem.closest<HTMLElement>('[data-folder-id]')?.dataset.folderId;
        const folder=store.folders.find(f=>f.id===folderId);
        const source=store.items().find(i=>i.id===(tab?.dataset.recordTab??file?.dataset.fileId));
        const primer=elem.closest<HTMLElement>('[data-attached-primer]')?.dataset.attachedPrimer;
        const translation=elem.closest<HTMLElement>('[data-translation-row]')?.dataset.translationRow;
        if(!source && !folder && !primer && !translation)return;
        e.preventDefault();
        const x=e.clientX,y=e.clientY;
        if(source)setPopup({x,y,label:source.name,actions:[
          ...browser.actions(source),
          {label:'Copy path',run:()=>void copyPath(source.id)},
          ...(workspacePath&&'__TAURI_INTERNALS__' in window?[{label:'Reveal on disk',run:()=>void revealOnDisk(source.id)}]:[]),
          {label:'Duplicate',run:()=>store.copyItem(source.id)},
          {label:'Copy to…',run:()=>setExplorer({kind:'copy',item:source})},
          {label:'Move to…',run:()=>setExplorer({kind:'move',item:source})},
          {label:'Rename…',run:()=>setExplorer({kind:'rename',item:source})},
          {label:'Download copy',run:()=>download(serializeRecord(source),source.name+(source.kind==='notebook'?'.ligatenote':'.ligate'))},
          {label:'Version history',run:()=>setHistoryItem(source)},
        ]});
        else if(folder)setPopup({x,y,label:folder.name,actions:[
          ...(workspacePath&&'__TAURI_INTERNALS__' in window?[{label:'Reveal on disk',run:()=>void revealOnDisk(folder.id)}]:[]),
          {label:'New folder…',run:()=>setExplorer({kind:'folder',parent:folder})},
          {label:'Create files here',run:()=>store.selectFolder(folder.id)},
          ...(folder.project?[{label:'Primer directory',children:[
            {label:'Open primer directory',run:()=>openRepository(folder.primerFolderId)},
            {label:'Assign primer directory…',run:()=>setAssignment({projectId:folder.id,directory:folder.primerFolderId??''})},
          ]}]:[]),
          {label:'Rename…',run:()=>setExplorer({kind:'renameFolder',folder})},
          {label:'Remove '+(folder.project?'project':'folder')+'…',run:()=>{
            if(window.confirm('Remove “'+folder.name+'” and move its contents up one level?'))store.removeFolder(folder.id);
          }},
        ]});
        else if(translation)setPopup({x,y,label:'Translation',actions:[
          {label:'Delete translation',run:()=>store.deleteTranslation(translation)},
        ]});
        else if(primer)setPopup({x,y,label:'Primer',actions:[
          {label:'Detach primer',run:()=>store.removePrimer(primer)},
        ]});
      }}
      onDragOver={(e) => { if (e.dataTransfer.types.includes('Files')) e.preventDefault(); }}
      onDrop={async (e) => {
        const files = [...e.dataTransfer.files];
        if (files.length === 0) return;
        e.preventDefault();

        // Sequencing reads dropped on an open sequence are aligned against it
        // there and then: no dialog, and no choosing a template.
        const reads: SangerRead[] = [];
        const rest: File[] = [];
        for (const file of files) {
          const bytes = new Uint8Array(await file.arrayBuffer());
          if (isAb1(bytes) || /\.ab1$|\.abi$/i.test(file.name)) {
            reads.push(parseRead(bytes, file.name.replace(/\.(ab1|abi)$/i, '')));
          } else {
            rest.push(file);
          }
        }

        if (reads.length > 0) {
          if (doc) {
            const alignment = alignReadsToTemplate(doc, reads, {
              name: `${doc.name}: ${reads.length === 1 ? reads[0]!.name : `${reads.length} reads`}`,
              runAt: new Date().toISOString().slice(0, 10),
            });
            store.addAlignment(alignment);
            const placed = alignment.rows.length - 1;
            store.say(alignment.problems.length > 0 && placed === 0
              ? `None of those reads match ${doc.name}.`
              : `Aligned ${placed} read${placed === 1 ? '' : 's'} to ${doc.name}.`);
          } else {
            store.say('Open the sequence the reads came from first, then drop them on it.');
          }
        }

        if (rest.length > 0) await openFiles(rest);
      }}
    >
      <header className="canvas-top">
        <div className="canvas-brand"><img width="30" height="30" src="/ligate-icon.svg" alt=""/>Ligate <span>Canvas</span></div>
        {!macMenu && <MenuBar menus={menus}/>}
        {!note&&<div className={'flex shrink-0 gap-0.5 pl-2 '+(macMenu?'':'border-l border-current/15')}>
          <HistoryButtons/>
        </div>}
        <ProjectLocation trigger={folderTrigger} onPath={setWorkspacePath}/>
      </header>

      <WorkspaceDialogs/>
      <IconHints/>
      <CopyNotice/>

      {launcher && <Launcher anchor={launcher} groups={creationGroups()} close={()=>setLauncher(null)}/>}
      {bulk && <BulkImport initial={bulk} guide={guide} workspace={workspacePath} close={()=>{setBulk(null);setGuide(false);}}/>}
      {popup && <ActionMenu {...popup} close={()=>setPopup(null)}/>}
      {historyItem && <Modal title={'Version history · '+historyItem.name} onClose={()=>setHistoryItem(null)}>
        <Versions id={historyItem.id} close={()=>setHistoryItem(null)}/>
      </Modal>}
      {assigning && assignment && <Modal title="Assign primer directory" onClose={()=>setAssignment(null)} footer={<>
        <button className={buttonClass} onClick={()=>setAssignment(null)}>Cancel</button>
        <button className={primaryButtonClass} onClick={()=>{
          store.assignPrimerFolder(assigning.id,assignment.directory||undefined);
          openRepository(assignment.directory);
          setAssignment(null);
        }}>Assign and open</button>
      </>}>
        <label className="block font-medium">Default repository for {assigning.name}
          <select aria-label="Primer directory" className="mt-2 w-full rounded border border-current/20 bg-transparent p-2"
            value={assignment.directory} onChange={e=>setAssignment({...assignment,directory:e.target.value})}>
            <option value="">Global · Workspace root</option>
            <option value={assigning.id}>This project · {assigning.name}</option>
            {store.folders.filter(f=>f.id!==assigning.id).map(f=>
              <option key={f.id} value={f.id}>{directoryLabel(f.id)}</option>)}
          </select>
        </label>
        <p className="mt-2 break-all text-[11px] opacity-70">{csvLocation(assignment.directory||undefined)}</p>
        <p className="mt-3">Existing primers stay in their original directories. Projects using the same directory share its primers.</p>
      </Modal>}
      {explorer && <ExplorerDialog action={explorer} path={workspacePath} choose={chooseFolder} close={()=>{setExplorer(null);setFilter('');}}/>}

      <div className="relative flex min-h-0 flex-1">
        <div className="canvas-sidebar" data-expanded={sidebarOpen&&!searchOpen&&!repositoryOpen}>
        <Rail
          onNew={launch}
          onRepository={()=>{setRepositoryOpen(!repositoryOpen);if(searchOpen)store.setDisplay({searchOpen:false});if(store.panel==='primers')store.setPanel(null);}}
          repositoryOpen={repositoryOpen}
          onSearch={() => {setRepositoryOpen(false);store.setDisplay({searchOpen:!searchOpen});}}
          searchOpen={searchOpen}
          onProjects={() => {setRepositoryOpen(false);store.setDisplay({sidebarOpen:repositoryOpen||searchOpen||!sidebarOpen,searchOpen:false});}}
          projectsOpen={sidebarOpen&&!repositoryOpen&&!searchOpen}
        />

        {sidebarOpen && !repositoryOpen && !searchOpen && (
          <aside className="canvas-files" onClickCapture={browser.activate}
            onDoubleClick={e=>{if((e.target as Element).closest('[data-file-id]')) workspace.setState({preview:undefined});}}
            onKeyDown={e=>{
              const row=(e.target as Element).closest<HTMLElement>('[data-file-id]');
              if(row&&e.key===' '){e.preventDefault();e.stopPropagation();workspace.setState({peek:row.dataset.fileId});}
            }}>
            <div className="border-b border-current/10 px-3 py-2 text-xs">
              <div className="flex items-center gap-2">
                <h2 className="mr-auto font-semibold">File Explorer</h2>
                <button className="text-[11px] font-medium text-emerald-700 hover:underline dark:text-teal"
                  aria-label="Set project folder" onClick={chooseFolder}>{workspacePath?'Change path':'Set path…'}</button>
                <button title="Download workspace ZIP" aria-label="Download workspace ZIP" onClick={()=>void archiveWorkspace()}>⇩</button>
                <button aria-label="Close File Explorer"
                  className="-my-1 -mr-1 grid size-6 place-items-center rounded text-base opacity-65 hover:bg-current/10 hover:opacity-100"
                  onClick={()=>store.setDisplay({sidebarOpen:false})}>
                  ×
                </button>
              </div>
              <div title={workspacePath||'Choose a workspace directory to save on disk'} className="mt-1 truncate text-[11px] opacity-65">
                {workspacePath?'Workspace · '+workspacePath:'Browser storage · No folder selected'}
              </div>
            </div>
            <div className="flex items-center gap-1 px-2 pt-2">
              <input
                className="min-w-0 flex-1 rounded border border-current/15 bg-transparent px-2 py-1 text-[12px] outline-none focus:border-teal"
                placeholder="Filter workspace file names"
                value={filter}
                onChange={(e) => setFilter(e.target.value)}
              />
              <button
                className="rounded border border-current/15 px-2 py-1 text-[12px] hover:bg-current/10"
                title="New folder"
                aria-label="New folder"
                onClick={() => {
                  const names=new Set(store.folders.filter(f=>!f.parentId).map(f=>f.name));
                  let name='New folder';
                  for(let i=2;names.has(name);i++)name='New folder '+i;
                  store.createFolder(name,null);
                }}
              >
                <svg width="16" height="16" viewBox="0 0 24 24" stroke="currentColor" fill="none" strokeWidth="1.7" strokeLinejoin="round" aria-hidden><path d="M3 5h7l2 3h9v12H3z M12 11v6 M9 14h6"/></svg>
              </button>
            </div>
            <div className="mx-2 flex items-center gap-3 border-b border-current/10 py-2 text-xs">
              <span className="mr-auto text-[10px] font-medium uppercase tracking-wider opacity-70">Workspace</span>
              <button title="Reveal active file" aria-label="Reveal active file" disabled={!item} className="opacity-60 hover:opacity-100" onClick={()=>{
                setFilter('');
                const parents=new Set<string>();
                let id:string|null|undefined=item&&store.folderOf[item.id];
                while(id&&!parents.has(id)){parents.add(id);id=store.folders.find(f=>f.id===id)?.parentId;}
                useStore.setState({collapsed:store.collapsed.filter(k=>!parents.has(k))});
                requestAnimationFrame(()=>document.querySelector<HTMLElement>('[data-file-id] [aria-current="true"]')?.focus());
              }}>
                <svg width="16" height="16" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden><circle cx="10" cy="10" r="6"/><path d="M10 0v6m0 8v6M0 10h6m8 0h6"/></svg>
              </button>
              <button title="Collapse all folders" aria-label="Collapse all folders" className="opacity-60 hover:opacity-100"
                onClick={()=>{setFilter('');useStore.setState({collapsed:store.folders.map(f=>f.id)});}}>
                <svg width="16" height="16" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden><path d="M4 1l6 6 6-6M4 19l6-6 6 6"/></svg>
              </button>
            </div>
            <SmartFolders/>
            <FileTree
              items={visibleItems}
              folders={shell.filter?[]:store.folders}
              folderOf={shell.filter?{}:store.folderOf}
              collapsed={filter.trim()?[]:store.collapsed}
              activeId={store.activeId}
              onOpen={browser.open}
              onToggleFolder={store.toggleFolder}
              onMove={browser.move}
              destinationId={store.destinationId}
              onRenameFolder={store.renameFolder}
            />
            {activePath&&<div title={activePath} aria-label="Active file path" className="truncate border-t border-current/10 px-3 pt-2 text-[11px] opacity-70">{activePath}</div>}
            <button className={'mx-2 mt-2 flex items-center justify-center gap-2 rounded-md border border-dashed py-2 text-xs '+(overZip?'border-teal bg-teal/10':'border-slate-400/70 bg-slate-400/10 hover:border-teal')}
              onClick={()=>setBulk([])} aria-label="Import ZIP or folder"
              onDragOver={e=>{e.preventDefault();e.stopPropagation();setOverZip(true);}}
              onDragLeave={()=>setOverZip(false)}
              onDrop={e=>{e.stopPropagation();e.preventDefault();setOverZip(false);void droppedFiles(e.dataTransfer).then(files=>setBulk(files)).catch(()=>store.say('Could not read this folder. Try the folder picker.'));}}>
              <span className="pointer-events-none text-lg" aria-hidden>＋</span>
              <span className="pointer-events-none text-left">Import ZIP or folder<span className="block text-[11px] opacity-60">Drop files or browse</span></span>
            </button>
            <button className="my-2 text-[11px] opacity-70 hover:underline" onClick={()=>{setGuide(true);setBulk([]);}}>Project import help</button>
          </aside>
        )}

        </div>
        {searchOpen && (
          <SearchPanel workspace={workspacePath}
            items={store.items()}
            onClose={() => store.setDisplay({searchOpen:false})}
            onOpen={(itemId, selection) => {
              store.setActive(itemId);
              if (selection && store.active()) {
                store.setView('sequence');
                store.select(selection);
              }
            }}
          />
        )}


        {repositoryOpen&&<aside aria-label="Primer library" className="canvas-library">
          <div className="flex items-center gap-3">
            <h1 className="text-2xl font-semibold tracking-tight">Primer library</h1>
            <span className="text-xs opacity-65">{saved.length} records</span>
            <button className="ml-auto rounded px-3 py-1 text-xl hover:bg-current/5" aria-label="Close repository" onClick={()=>setRepositoryOpen(false)}>×</button>
          </div>
          {repository}
        </aside>}
        <main hidden={repositoryOpen} className="flex min-w-0 flex-1 flex-col overflow-hidden">
          <TabStrip/>
          {item && <div className="canvas-crumbs">
            <button title="Lineage and notebook backlinks" aria-label="Lineage and links" onClick={()=>workspace.setState({links:item.id})}>
              <svg width="16" height="16" fill="none" stroke="currentColor" viewBox="0 0 18 18"><rect x="1" y="2" width="6" height="5" rx="1"/><rect x="11" y="11" width="6" height="5" rx="1"/><path d="M4 7v6h7"/></svg>Lineage
            </button>
            <button title="Open beside" aria-label="Open beside" onClick={e=>{
              const r=e.currentTarget.getBoundingClientRect();
              setPopup({label:'Open beside',x:r.left,y:r.bottom,actions:[...store.items().map(i=>({
                label:i.name,run:()=>workspace.setState({side:i.id})})),{label:'Primer library',run:()=>{setRepositoryOpen(false);workspace.setState({side:'@library'});}}]});
            }}>◫ Beside</button>
            <button title="Search commands" aria-label="Search commands" onClick={()=>store.setPaletteOpen(true)}>
              <Glyph name="search"/> Commands <kbd>⌘ / Ctrl K</kbd>
            </button>
            <div className="min-w-0 truncate mr-auto" title={activePath}>
              <span className="opacity-60">{store.folderOf[item.id]?directoryLabel(store.folderOf[item.id]!):'Workspace'}　/　</span>
              <strong>{item.name}</strong>
            </div>
          </div>}
          <div className="document-tools">
          <nav className="flex flex-wrap items-center gap-x-4 gap-y-1 border-b border-current/10 px-4" aria-label="Views">
            {viewTabs.map((tab) => (
              <button
                key={tab} aria-label={VIEW_LABELS[tab]} aria-pressed={store.view===tab}
                className={[
                  'border-b-2 py-2 text-[11px] font-medium tracking-[0.09em] uppercase',
                  store.view === tab
                    ? 'border-teal text-teal'
                    : 'border-transparent opacity-55 hover:opacity-100',
                ].join(' ')}
                onClick={() => store.setView(tab)}
              >
                {tab==='map'?'Circular':tab==='sequence'?'Sequence':tab==='linear'?'Linear':VIEW_LABELS[tab]}
              </button>
            ))}
            {count>0&&<button className="rounded bg-teal/10 px-2 py-1 text-xs" onClick={togglePrimerFeatures}
              title="Show imported primer annotations on this record">{count} primer {count===1?'annotation':'annotations'} hidden</button>}
            {doc && <Visibility primerCount={keys.length} hiddenCount={count} togglePrimerFeatures={togglePrimerFeatures} view={store.view} tracks={tracks} toggle={toggleTrack}
              linear={linearSplit} setLinear={linearSplit=>store.setDisplay({linearSplit})} cuts={store.showEnzymes}
              toggleCuts={store.toggleShowEnzymes} frames={store.showFrames} toggleFrames={store.toggleShowFrames}/>}
            {doc && <>
              <button className="rounded bg-navy px-3 py-1 text-xs text-white dark:bg-teal dark:text-navy" aria-haspopup="menu"
                aria-expanded={popup?.label==='Create'} aria-label="Create" title="Insert into this record" onClick={e=>createMenu(e.currentTarget)}>Insert <span aria-hidden>⌄</span></button>
            </>}
          </nav>

          {doc&&<button className="tool-toggle" title="Toggle inspector shortcuts" aria-label="Toggle inspector shortcuts"
            aria-expanded={!shell.layout.collapseTools} onClick={()=>layout({collapseTools:!shell.layout.collapseTools})}>☰</button>}
          {doc && !shell.layout.collapseTools && (<nav className="canvas-inspectors" aria-label="Panels">
        {PANEL_TABS.map((tab) => (
          <button
            key={tab}
            className={[
              'flex h-9 w-9 items-center justify-center rounded',
              store.panel === tab ? 'bg-teal/20 text-teal' : 'opacity-60 hover:bg-current/5 hover:opacity-100',
            ].join(' ')}
            aria-pressed={store.panel === tab}
            aria-label={PANEL_LABELS[tab]}
            title={PANEL_LABELS[tab]}
            onClick={() => store.setPanel(tab)}
          >
            <PanelIcon tab={tab} /><span>{PANEL_LABELS[tab]}</span>
          </button>
        ))}
      </nav>)}
          </div>
          {item && (
            <Provenance
              doc={item}
              items={store.items()}
              onOpen={store.setActive}
              onShowPrimers={() => store.panel === 'primers' || store.setPanel('primers')}
            />
          )}

          <div className="relative flex min-h-0 flex-1">
            <div className="work-panes" data-stacked={shell.layout.stacked}
              onDragOver={e=>{if(e.dataTransfer.types.includes('application/x-canvas-tab'))e.preventDefault();}}
              onDrop={e=>{
                const id=e.dataTransfer.getData('application/x-canvas-tab');
                if(!id||!store.items().some(i=>i.id===id))return;
                e.preventDefault();e.stopPropagation();
                workspace.setState({side:id});
                layout({stacked:e.clientY>e.currentTarget.getBoundingClientRect().bottom-110});
              }}>
            <div className="@container min-h-0 min-w-0 flex-1 overflow-hidden"
              onPointerDownCapture={()=>{if(shell.preview)workspace.setState({preview:undefined});}}
              onKeyDownCapture={()=>{if(shell.preview)workspace.setState({preview:undefined});}}>
              {item ? (
                <Body
                  item={displayed ?? item}
                  tracks={viewTracks}
                  linearSplit={linearSplit}
                  toggleIndices={() => toggleTrack('indices')}
                  openTranslation={() => setDialog('translate')}
                  onCreateAnnotation={() => setDialog('feature')}
                  onCreatePrimer={createPrimer}
                  onType={askBeforeTyping}
                  onDelete={askBeforeDeleting}
                />
              ) : (
                <StartScreen onNew={() => setDialog('new')} />
              )}
            </div>

            <Companion repository={repository}/>
            </div>
            {doc && (
              <SidePanel
                doc={doc}
                onCreateAnnotation={() => setDialog('feature')}
                onCreatePrimer={createPrimer}
                onAlignReads={() => setDialog('sanger')}
                onCompareSequences={() => setDialog('compare')}
                onDesignPrimers={() => setDialog('wizard')}
                download={download}
                hidden={hidden}
                toggleHidden={store.toggleHidden}
                onAttach={()=>setDialog('attach')}
                repository={repository}
              />
            )}
          </div>

          <footer className="flex items-center gap-3 border-t border-current/10 px-4 py-1 text-[11px]">
            {doc && <SelectionBar doc={doc} selection={store.selection} cursor={store.cursor} onReveal={() => {
              if (store.view !== 'split') store.setView('sequence');
              if (store.selection) store.select({ ...store.selection });
            }} />}
            {store.statusMessage && <span className="text-teal">{store.statusMessage}</span>}
            <span className="ml-auto opacity-40" title="The number on the download this copy came from">
              {BUILD_LABEL}
            </span>
          </footer>
        </main>
      </div>

      <input
        ref={fileInput}
        type="file"
        multiple
        accept={[...OPENABLE_EXTENSIONS,'.ligatenote','.ligate'].join(',')}
        className="hidden"
        onChange={async (e) => {
          const files = [...(e.target.files ?? [])];
          e.target.value = '';
          await openFiles(files);
        }}
      />

      {store.paletteOpen && <CommandPalette menus={menus} onClose={() => store.setPaletteOpen(false)} />}

      {(dialog === 'feature'||dialog==='coding') && doc && store.selection && (
        <AddFeatureDialog initialType={dialog==='coding'?'CDS':undefined}
          selection={store.selection}
          onClose={() => setDialog(null)}
          onAdd={(name, type, strand, alsoTranslate) => {
            const { start, end } = store.selection!;
            store.addFeature({ name, type, strand, start, end });
            if (!alsoTranslate) return;
            // Open a translation as a file of its own, linked back
            // to the sequence it was read from.
            const bases = subsequence(doc, start, end);
            const made = store.createProtein({
              name: `${name} protein`,
              seq: translate(strand === 1 ? bases : reverseComplement(bases)),
              translatedFrom: { documentId: doc.id, documentName: doc.name, start, end, strand },
              history: [{
                id: newId('step'),
                kind: 'translated',
                description: `Translated from ${name} in ${doc.name}.`,
                at: new Date().toISOString(),
                parents: [doc.id],
              }],
            });
            store.say(`${made.name}: ${made.seq.length} residues, kept as its own file.`);
          }}
        />
      )}

      {dialog === 'attach' && doc && <AttachDialog doc={doc} documents={store.documents} notes={store.notes} saved={saved} repositorySelector={repositorySelector}
        close={()=>setDialog(null)} attach={rows=>{
          store.attachPrimers(rows,repositoryId);
          store.say('Attached '+rows.length+' to '+doc.name+'.');
        }}/>}
      {dialog === 'primer' && doc && store.selection && (
        <AddPrimerDialog
          doc={doc}
          selection={store.selection}
          strand={primerStrand}
          onClose={() => setDialog(null)}
          onAdd={(name, sequence, keep, overhang, site) => {
            const createdAt=new Date().toISOString();
            if (keep) store.attachPrimers([{id:newId('oligo'), name, sequence,overhang,site,createdAt}],repositoryId);
            else store.addPrimer({name,sequence,overhang,site,createdAt});
            store.say('Added '+(keep ? saved.find(p=>p.sequence===sequence)?.name ?? name : name)+' to '+doc.name+'.');
          }}
        />
      )}
      <DialogNavigation.Provider value={doc && ['design','clone','gibson','goldenGate'].includes(dialog ?? '') ?
        <nav aria-label="Cloning methods" className="flex gap-2 border-b border-current/10 px-4 pt-2">
          {([['gibson','Gibson'],['goldenGate','Golden Gate'],['clone','Restriction'],['design','PCR']] as const).map(([id,name]) =>
            <button key={id} aria-pressed={dialog===id} onClick={()=>setDialog(id)}
              className="border-b-2 border-transparent px-2 py-2 text-xs aria-pressed:border-teal">{name}</button>)}
        </nav> : null}>
      {dialog === 'design' && doc && (
        <DesignPrimersDialog
          doc={doc}
          selection={store.selection}
          onClose={() => setDialog(null)}
          onAdd={(primers) => {
            const pairId=primers.length===2?newId('pair'):null;
            for (const p of primers) store.addPrimer(pairId?{...p,pairId}:p);
            if(store.panel!=='primers')store.setPanel('primers');
            store.say(`Added ${primers.length} primers.`);
          }}
        />
      )}
      {dialog === 'detect' && doc && (
        <DetectFeaturesDialog
          doc={doc}
          documents={store.documents}
          onClose={() => setDialog(null)}
          onAdd={(features) => {
            for (const f of features) store.addFeature(f);
            store.setPanel('features');
            store.say(`Added ${features.length} feature${features.length === 1 ? '' : 's'}.`);
          }}
        />
      )}
      {dialog === 'orfs' && doc && (
        <OrfDialog
          doc={doc}
          onClose={() => setDialog(null)}
          onSelect={store.select}
          onAdd={(features: Array<Omit<Feature, 'id'>>) => {
            for (const f of features) store.addFeature(f);
            store.setPanel('features');
            store.say(`Added ${features.length} reading frame${features.length === 1 ? '' : 's'} as features.`);
          }}
        />
      )}
      {dialog === 'gel' && doc && (
        <GelDialog doc={doc} enzymeSet={store.enzymeSet} onClose={() => setDialog(null)} />
      )}
      {dialog === 'sanger' && doc && (
        <SangerDialog
          doc={doc}
          onSelect={store.select}
          onClose={() => setDialog(null)}
          onSaveAlignment={(alignment) => {
            store.addAlignment(alignment);
            store.say(`Kept ${alignment.name}, ${alignment.rows.length - 1} reads.`);
          }}
        />
      )}
      {dialog === 'compare' && (
        <CompareDialog
          documents={store.documents}
          onClose={() => setDialog(null)}
          onSave={(alignment) => {
            store.addAlignment(alignment);
            store.say(alignment.rows.length === 0
              ? 'Nothing could be aligned.'
              : `Aligned ${alignment.rows.length} sequences into ${alignment.columns} columns.`);
          }}
        />
      )}
      {dialog === 'crispr' && doc && (
        <CrisprDialog
          doc={doc}
          documents={store.documents}
          selection={store.selection ?? undefined}
          onSelect={store.select}
          onClose={() => setDialog(null)}
          onAdd={(features) => {
            for (const f of features) store.addFeature(f);
            store.setPanel('features');
            store.say(`Added ${features.length} guide${features.length === 1 ? '' : 's'} as features.`);
          }}
        />
      )}
      {(dialog === 'gibson' || dialog === 'goldenGate') && (
        <AssemblyDialog key={dialog}
          documents={store.documents}
          mode={dialog === 'gibson' ? 'gibson' : 'goldenGate'}
          onClose={() => setDialog(null)}
          onOpen={(product) => {
            store.openDocument(product);
            store.say(`Opened ${product.name}, ${formatBases(product.seq.length)} bp.`);
          }}
        />
      )}
      {dialog === 'codon' && doc && (
        <CodonDialog
          doc={doc}
          documents={store.documents}
          selection={store.selection ?? undefined}
          onClose={() => setDialog(null)}
          onOpen={(product) => {
            store.openDocument(product);
            store.say(`Opened ${product.name}, ${formatBases(product.seq.length)} bp.`);
          }}
        />
      )}
      {dialog === 'new' && (
        <NewItemDialog initialKind={draft?.kind} initialText={draft?.text}
          onClose={() => {setDraft(null);setDialog(null);}}
          onCreate={(kind, name, text) => {
            if (kind === 'notebook') store.createNote(name, text);
            else if (kind === 'protein') store.createProtein({ name, seq: text });
            else store.createSequence(name, kind, text);
            store.say(`Created ${name}.`);
          }}
        />
      )}
      {dialog === 'translate' && doc && (
        <TranslateDialog
          doc={doc}
          selection={translationStrand?{start:store.selection?.start??0,end:store.selection?.end??doc.seq.length,strand:translationStrand}:store.selection}
          onClose={() => {setTranslationStrand(null);setDialog(null);}}
          onCreate={(protein) => {
            setTranslationStrand(null);
            const made = store.createProtein({
              ...protein,
              history: [{
                id: newId('step'),
                kind: 'translated',
                description: `Translated from ${protein.translatedFrom.documentName}.`,
                at: new Date().toISOString(),
                parents: [protein.translatedFrom.documentId],
              }],
            });
            store.say(`${made.name}: ${made.seq.length} residues.`);
          }}
        />
      )}
      {(dialog === 'insert' || dialog === 'replace') && doc && (
        <PasteBasesDialog
          mode={dialog === 'replace' ? 'replace' : 'insert'}
          selection={store.selection}
          onClose={() => setDialog(null)}
          onApply={(bases, start, end) => store.replaceBases(start, end, bases)}
        />
      )}
      {dialog === 'import' && (
        <ImportDialog
          onClose={() => setDialog(null)}
          onImport={(name, text) => {
            const opened = store.openFromText(name, text);
            store.say(`Imported ${opened} sequence${opened === 1 ? '' : 's'}.`);
            return opened;
          }}
        />
      )}
      {dialog === 'wizard' && doc && (
        <PrimerWizard
          doc={doc}
          selection={store.selection}
          onClose={() => setDialog(null)}
          onAdd={(primers, alsoToLibrary) => {
            const pairId=primers.length===2?newId('pair'):null;
            if(alsoToLibrary)store.attachPrimers(primers.map(p=>({...p,id:newId('oligo'),pairId:pairId??undefined})),repositoryId);
            else for (const p of primers) store.addPrimer(pairId?{...p,pairId}:p);
            if(store.panel!=='primers')store.setPanel('primers');
            store.say(`Added ${primers.length} primers${alsoToLibrary ? ', and kept them in the repository' : ''}.`);
          }}
        />
      )}
      {dialog === 'oligos' && (
        <ImportOligosDialog initial={importText} existing={saved}
          onClose={() => {setImportText('');setDialog(null);}}
          onImport={(primers) => {
            store.addOligos(primers.map(p=>({...p,repositoryId})));
            if(!repositoryOpen && store.panel!=='primers')store.setPanel('primers');
            store.say(`Imported ${primers.length} primer${primers.length === 1 ? '' : 's'}.`);
          }}
        />
      )}
      {pendingEdit && doc && (
        <EditBasesDialog
          mode={pendingEdit.mode}
          doc={doc}
          start={pendingEdit.start}
          end={pendingEdit.end}
          initial={pendingEdit.initial}
          onClose={() => {
            setPendingEdit(null);
            // Hand the keyboard back to the bases, so the next key edits again.
            requestAnimationFrame(() => {
              const editor = document.querySelector('textarea[data-seq-editor]') as HTMLTextAreaElement | null;
              editor?.focus({ preventScroll: true });
            });
          }}
          onApply={(start, end, bases) => {
            store.replaceBases(start,end,bases);
          }}
        />
      )}
      {dialog === 'enzymes' && (
        <EnzymeSetDialog
          current={store.enzymeSet}
          onClose={() => setDialog(null)}
          onChoose={(enzymes) => {
            store.setEnzymeSet(enzymes);
            store.say(`Using ${enzymes.length} enzymes.`);
          }}
        />
      )}
      {dialog === 'clone' && doc && (
        <RestrictionCloneDialog
          documents={store.documents}
          activeId={doc.id}
          onClose={() => setDialog(null)}
          onDone={(result, note) => {
            store.openDocument(result);
            store.setPanel('history');
            store.say(note);
          }}
        />
      )}
      </DialogNavigation.Provider>
    </div>
    </RepositoryContext.Provider>
  );
}

function Body({ item, tracks, linearSplit, toggleIndices, openTranslation, onCreateAnnotation, onCreatePrimer, onType, onDelete }: {
  item: Item;
  tracks: Tracks;
  linearSplit: boolean;
  toggleIndices: () => void;
  openTranslation: () => void;
  onCreateAnnotation: () => void;
  onCreatePrimer: (strand: Strand) => void;
  onType: (bases: string) => void;
  onDelete: (direction: 'backward' | 'forward' | 'cut') => void;
}) {
  const store = useStore();
  const cutSites = store.cutSites();

  if (isNotebook(item)) {
    return (
      <NotebookView key={item.id}
        entry={item}
        items={store.items()}
        onChange={(change) => store.updateNote(item.id, change)}
        onOpen={store.setActive}
      />
    );
  }

  if (isProtein(item)) return <ProteinBody protein={item} />;

  const doc = item as DnaSequence;
  const showPrimer=(id:string) => {
            if (store.panel !== 'primers') store.setPanel('primers');
            requestAnimationFrame(() => {
              const button = document.getElementById(`primer-row-${id}`);
              button?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
              button?.focus({ preventScroll: true });
            });
          };
  const mapProps = { doc, cutSites, onlyUniqueCutters: store.onlyUniqueCutters,
    selection: store.selection, onSelect: store.select, tracks };
  switch (store.view) {
    case 'linear':
      return <><PrimerCard doc={doc} open={showPrimer}/><LinearMap {...mapProps}/></>;
    case 'map':
      return <><PrimerCard doc={doc} open={showPrimer}/><PlasmidMap {...mapProps}/></>;
    case 'sequence':
    case 'split':
      return (
        <div className={store.view === 'split' ? 'split-view' : 'h-full'}>
          <PrimerCard doc={doc} open={showPrimer}/>
          {store.view === 'split' && <div className="canvas-overview">
            <div className="min-h-0 flex-1">
              {linearSplit ? <LinearMap {...mapProps}/> : <PlasmidMap {...mapProps}/>}
            </div>
            {!linearSplit && tracks.mapAnnotations && store.zoom===1 && doc.features.length>0 &&
              <details className="canvas-key" open>
                <summary>Features · {doc.features.length}</summary>
                {doc.features.map(f=><button key={f.id} title={f.name}
                  aria-label={'Select feature '+f.name}
                  aria-pressed={store.selection?.start===f.start && store.selection.end===f.end}
                  onClick={e=>store.select({start:f.start,end:f.end,strand:f.strand},e.shiftKey)}>
                  <i style={{backgroundColor:featureColor(f)}}/>
                  <span className="truncate">{f.name}</span>
                  <small>{f.start+1}–{f.end}</small>
                </button>)}
              </details>}
          </div>}
        <SequenceView
          doc={doc}
          cutSites={store.onlyUniqueCutters ? uniqueCutters(cutSites) : cutSites}
          selection={store.selection}
          onSelect={store.select}
          tracks={tracks}
          toggleIndices={toggleIndices}
          openTranslation={openTranslation}
          onDeleteTranslation={store.deleteTranslation}
          onDetachPrimer={store.removePrimer}
          onShowPrimer={showPrimer}
          showFrames={store.showFrames}
          cursor={store.cursor}
          onPlaceCursor={store.placeCursor}
          onType={onType}
          onDelete={onDelete}
          onCreateAnnotation={onCreateAnnotation}
          onCreatePrimer={onCreatePrimer}
          onMessage={store.say}
        />
        </div>
      );
    default:
      return null;
  }
}

function ProteinBody({ protein }: { protein: ProteinSequence }) {
  const store = useStore();
  if (store.view === 'composition') return <CompositionView protein={protein} />;
  return <ProteinView protein={protein} colored />;
}

function TabStrip() {
  const store = useStore();
  const open: Item[] = store.items().filter(item=>!store.closedTabs.includes(item.id));
  if (open.length === 0) return null;
  return (
    <div className="canvas-tabs">
      {open.map((d) => (
        <div
          draggable onDragStart={e=>e.dataTransfer.setData('application/x-canvas-tab',d.id)}
          data-preview={workspace.getState().preview===d.id}
          onDoubleClick={()=>workspace.setState({preview:undefined})}
          key={d.id} data-record-tab={d.id} data-active={d.id===store.activeId}
          className={[
            'group flex items-center gap-2 rounded-t px-3 py-1.5 text-[12px]',
            d.id === store.activeId ? 'bg-white shadow-sm dark:bg-[#102420]' : 'opacity-60 hover:opacity-100',
          ].join(' ')}
        >
          <Glyph name={d.kind==='notebook'?'file':d.kind==='protein'?'protein':'dna'}/><button onClick={() => store.setActive(d.id)}>{d.name}</button>
          <button
            className="opacity-0 group-hover:opacity-60 hover:!opacity-100"
            aria-label={`Close ${d.name}`}
            onClick={() => store.closeItem(d.id)}
          >
            ×
          </button>
        </div>
      ))}
    </div>
  );
}

function StartScreen({ onNew }: { onNew: () => void }) {
  const store = useStore();
  return (
    <div className="flex h-full flex-col items-center justify-center gap-4 text-center">
      <img src="/ligate-icon.svg" alt="" width={72} height={72} className="rounded-2xl" />
      <div>
        <h1 className="text-lg font-semibold">Ligate Canvas</h1>
        <p className="mt-1 text-[13px] opacity-60">Open a sequence, or start a new one.</p>
      </div>
      <div className="flex gap-2">
        <button
          className="rounded bg-navy px-3 py-1.5 text-[12px] text-white dark:bg-teal dark:text-navy"
          onClick={() => store.addImported([demoPlasmid()],[])}
        >
          Open pUC19 example
        </button>
        <button
          className="rounded border border-current/20 px-3 py-1.5 text-[12px] hover:bg-current/10"
          onClick={onNew}
        >
          New
        </button>
      </div>
    </div>
  );
}

/** Set by the installer build; a copy run from source has none. */
const BUILD_LABEL = import.meta.env['VITE_LIGATE_BUILD'] ? `Build ${import.meta.env['VITE_LIGATE_BUILD']}` : 'Development build';



/** The narrow rail: projects, search, and making something new. */
function Rail({ onRepository,repositoryOpen,onNew, onSearch, searchOpen, onProjects, projectsOpen }: {
  onNew: (event:React.MouseEvent<HTMLButtonElement>) => void;
  onRepository:()=>void;
  repositoryOpen:boolean;
  onSearch: () => void;
  searchOpen: boolean;
  onProjects: () => void;
  projectsOpen: boolean;
}) {
  return (
    <nav aria-label="Main">
      <button aria-label="File Explorer" title="File Explorer" aria-pressed={projectsOpen} onClick={onProjects}>
        <Glyph name="folder"/><span>Projects</span>
      </button>
      <button aria-label="Search" title="Search" aria-pressed={searchOpen} onClick={onSearch}>
        <Glyph name="search"/><span>Search</span>
      </button>
      <button aria-pressed={repositoryOpen} aria-label="Primer repository" title="Primer repository" onClick={onRepository}>
        <Glyph name="book"/><span>Primer library</span>
      </button>
      <button title="Create new" aria-label="Create new" onClick={onNew}>
        <Glyph name="plus"/><span>New</span>
      </button>
    </nav>
  );
}

function ExportPanel({doc,download}: {doc:DnaSequence; download:(text:string,name:string)=>void}) {
  const [format,setFormat] = useState('gb');
  const [colors,setColors] = useState(true);
  const name = doc.name+(format==='csv'?'-primers':'')+'.'+format;
  function save() {
    const file = format==='gb' ? toGenBank(doc,colors)
      : format==='csv' ? oligosToCsv(doc.primers) : toFasta(doc);
    download(file,name);
  }
  return <div className="grid gap-3 p-4">
    <label>File format
      <select className="mt-1 block w-full rounded border border-current/20 p-2" value={format} onChange={e=>setFormat(e.target.value)}>
        <option value="gb">GenBank (.gb)</option>
        <option value="fasta">FASTA (.fasta)</option>
        <option value="csv">Attached primers (.csv)</option>
      </select>
    </label>
    {format==='gb' && <label><input type="checkbox" checked={colors} onChange={e=>setColors(e.target.checked)}/> Include saved feature colors</label>}
    <p className="opacity-65">{format==='gb'?'Includes all annotations, even hidden ones.':format==='csv'?doc.primers.length+' attached primers':'Sequence only'}</p>
    <button className="rounded bg-navy p-2 break-all text-white dark:bg-teal dark:text-navy disabled:opacity-40"
      disabled={format==='csv' && !doc.primers.length} onClick={save}>Download {name}</button>
  </div>;
}

function SidePanel({
  download, onAttach, hidden, toggleHidden,
  doc, onCreateAnnotation, onCreatePrimer, onAlignReads, onCompareSequences, onDesignPrimers, repository,
}: {
  doc: DnaSequence;
  onCreateAnnotation: () => void;
  onCreatePrimer: (strand: Strand) => void;
  onAlignReads: () => void;
  onCompareSequences: () => void;
  onDesignPrimers: () => void;
  download: (text:string,name:string)=>void;
  onAttach: ()=>void;
  hidden: Set<string>;
  toggleHidden: (id:string|string[])=>void;
  repository:React.ReactNode;
}) {
  const store = useStore();
  const cutSites = store.cutSites();
  const open = store.panel;
  const hasSelection = store.selection !== null;
  const needsSelection = hasSelection ? undefined : 'Select bases on the sequence first';

  return (
    <aside className="canvas-inspector flex shrink-0">
      {open && (
        <div className={(open==='alignments'?'w-[min(620px,52vw)] ':open==='primers'?'relative w-[460px] ':'w-[420px] ')+"flex max-[1100px]:absolute max-[1100px]:inset-y-0 max-[1100px]:right-0 max-[1100px]:z-30 max-[1100px]:max-w-full bg-white dark:bg-navy-700 min-w-0 flex-col border-l border-current/10 text-[12px]"} aria-label={`${PANEL_LABELS[open]} panel`}>
          <header className={open==='primers'?'absolute right-2 top-2 z-10':'flex items-center gap-2 border-b border-current/10 px-3 py-2'}>
            <h2 hidden={open==='primers'} className="text-[11px] font-medium uppercase tracking-[0.09em] opacity-70">{PANEL_LABELS[open]}</h2>
            <div className="ml-auto flex items-center gap-1.5">
              {open === 'features' && (
                <button className={createButton} disabled={!hasSelection} title={needsSelection} onClick={onCreateAnnotation}>
                  + Create annotation
                </button>
              )}
              {open === 'alignments' && (
                <DropButton
                  label="+ Create alignment"
                  items={[
                    { label: 'Align sequencing reads', detail:'Reference · '+doc.name, run: onAlignReads },
                    { label: 'Compare sequences', detail:'Multiple sequences without a fixed reference', run: onCompareSequences },
                  ]}
                />
              )}
              <button
                className="rounded px-1.5 py-0.5 opacity-50 hover:bg-current/10 hover:opacity-100"
                aria-label="Close panel"
                title="Close panel"
                onClick={() => store.setPanel(open)}
              >
                ×
              </button>
            </div>
          </header>
          <div className="min-h-0 flex-1 overflow-auto">
            {open === 'features' && (
              <FeaturesTable hidden={hidden} toggleHidden={toggleHidden} doc={doc} onSelect={store.select} onRemove={store.removeFeature} />
            )}
            {open === 'primers' && (
              <PrimersTable key={doc.id} doc={doc} onSelect={store.select} actions={<>
                <DropButton
                  label="Create primers" up
                  items={[
                    { label: 'Forward primer from selection', disabled: !hasSelection, title: needsSelection, run: () => onCreatePrimer(1) },
                    { label: 'Reverse primer from selection', disabled: !hasSelection, title: needsSelection, run: () => onCreatePrimer(-1) },
                    { label: 'Primer wizard…', run: onDesignPrimers },
                  ]}
                />
                <button className="rounded bg-current/10 py-2" title="Attach from sheet" onClick={onAttach}>Attach existing</button>
              </>}>
                {repository}
              </PrimersTable>
            )}
            {open === 'enzymes' && (
              <EnzymesTable
                doc={doc}
                cutSites={cutSites}
                onlyUniqueCutters={store.onlyUniqueCutters}
                onSelect={store.select}
              />
            )}
            {open === 'alignments' && (
              <AlignmentView
                alignments={store.alignments}
                activeId={store.activeAlignmentId}
                onSelect={store.setActiveAlignment}
                onRemove={store.removeAlignment}
                onDescribe={store.describeRun}
              />
            )}
            {open === 'export' && <ExportPanel doc={doc} download={download}/>}
            {open === 'history' && <><Versions id={doc.id}/><HistoryList doc={doc} /></>}
          </div>
        </div>
      )}

    </aside>
  );
}

const createButton = 'rounded bg-navy px-2.5 py-1 text-[12px] text-white disabled:opacity-40 dark:bg-teal dark:text-navy';

/** A Create button that opens a short list of what can be made. */
function DropButton({ label, items, up=false }: {
  up?:boolean;
  label: string;
  items: Array<{ label: string; detail?:string; run: () => void; disabled?: boolean; title?: string }>;
}) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false); };
    window.addEventListener('mousedown', away);
    return () => window.removeEventListener('mousedown', away);
  }, [open]);
  return (
    <div ref={box} className="relative">
      <button className={up?createButton+" w-full py-2":createButton} aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen(!open)}>
        {`${label} ${up?'▴':'▾'}`}
      </button>
      {open && (
        <div role="menu" className={(up?"bottom-full left-0 mb-1":"top-full right-0 mt-1")+" absolute z-40 w-[min(276px,72vw)] rounded border border-current/15 bg-white py-1 shadow-lg dark:bg-[#141c30]"}>
          {items.map((item) => (
            <button
              key={item.label}
              role="menuitem"
              className="block w-full px-3 py-1.5 text-left hover:bg-teal/15 disabled:opacity-40 disabled:hover:bg-transparent"
              disabled={item.disabled}
              title={item.title}
              onClick={() => { setOpen(false); item.run(); }}
            >
              {item.label}
              {item.detail && <span className="mt-0.5 block text-[11px] opacity-60">{item.detail}</span>}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

/** Inspector glyphs share a 24-unit grid and inherit the selected tool's ink. */
const panelGlyphs: Record<PanelTab, React.ReactNode> = {
  features: <>
    <path d="M3 4h10l8 8-9 9-9-9Z"/>
    <circle cx="8" cy="9" r="1.6"/>
  </>,
  enzymes: <>
    <path d="M2 8h6m6 0h8M2 16h8m6 0h6"/>
    <path d="M12 3 9 12h6l-3 9" strokeWidth="2.4"/>
  </>,
  primers: <>
    <path d="M2 18h20M4 6h13l4 3-4 3H4Z"/>
    <path d="M6 12v3m4-3v3m4-3v3"/>
  </>,
  history: <>
    <path d="M6 8v8m0-4h7a5 5 0 0 0 5-5"/>
    <circle cx="6" cy="5" r="2.5"/>
    <circle cx="6" cy="19" r="2.5"/>
    <circle cx="18" cy="5" r="2.5"/>
  </>,
  alignments: <>
    <rect x="9" y="3" width="6" height="18" rx="1.5"/>
    <path d="M3 6h3m12 0h3M3 12h3m12 6h3M3 18h3M9 9h6M9 15h6"/>
  </>,
  export: <>
    <path d="M13 3H4v18h13v-5M9 15 21 3m-7 0h7v7"/>
  </>,
};

function PanelIcon({ tab }: { tab: PanelTab }) {
  return <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor"
    strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    {panelGlyphs[tab]}
  </svg>;
}
