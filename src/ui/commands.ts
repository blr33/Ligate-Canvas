import type { PanelTab, ViewTab } from '../state/store';

export interface Command {
  id: string;
  label: string;
  /** Written in the portable form; the menu renders the platform's symbols. */
  shortcut?: string;
  run?: () => void;
  enabled?: boolean;
  checked?: boolean;
  separatorBefore?: boolean;
}

export interface Menu {
  title: string;
  items: Command[];
}

export interface CommandContext {
  hasDocument: boolean;
  hasSelection: boolean;
  isCircular: boolean;
  view: ViewTab;
  panel: PanelTab | null;
  canUndo: boolean;
  canRedo: boolean;
  showEnzymes: boolean;
  onlyUniqueCutters: boolean;
  showFrames: boolean;
  theme: 'light' | 'dark';
  actions: {
    newItem: () => void;
    undo: () => void;
    redo: () => void;
    duplicateItem: () => void;
    importSequences: () => void;
    insertBases: () => void;
    replaceSelection: () => void;
    deleteSelection: () => void;
    copyAs: (form: 'complement' | 'rna' | 'cdna') => void;
    saveNote?: (() => void) | undefined;
    newNotebookEntry: () => void;
    translateToProtein: () => void;
    openFile: () => void;
    closeTab: () => void;
    exportFasta: () => void;
    exportGenBank: () => void;
    copySelection: () => void;
    copyReverseComplement: () => void;
    copyTranslation: () => void;
    selectAll: () => void;
    setView: (view: ViewTab) => void;
    setPanel: (panel: PanelTab) => void;
    toggleShowEnzymes: () => void;
    toggleUniqueCutters: () => void;
    toggleShowFrames: () => void;
    toggleTheme: () => void;
    reverseComplement: () => void;
    setOrigin: () => void;
    toggleTopology: () => void;
    addFeatureFromSelection: () => void;
    addPrimerFromSelection: () => void;
    designPrimers: () => void;
    primerWizard: () => void;
    attachPrimers: () => void;
    importPrimers: () => void;
    exportPrimers: () => void;
    detectFeatures: () => void;
    findOrfs: () => void;
    simulateGel: () => void;
    alignReads: () => void;
    compareSequences: () => void;
    designGuides: () => void;
    gibsonAssembly: () => void;
    goldenGateAssembly: () => void;
    optimizeCodons: () => void;
    openPalette: () => void;
    restrictionClone: () => void;
    chooseEnzymeSet: () => void;
  };
}

/**
 * The whole menu bar. Commands with no `run` are not built yet: they appear
 * greyed out so the shape of the application is visible from the start.
 */
export function buildMenus(ctx: CommandContext): Menu[] {
  const { actions: a } = ctx;
  const doc = ctx.hasDocument;
  const sel = ctx.hasSelection;

  return [
    {
      title: 'File',
      items: [
        { id: 'file.new', label: 'New…', shortcut: 'Mod+N', run: a.newItem },
        { id: 'file.newEntry', label: 'New Notebook Entry', shortcut: 'Mod+Shift+N', run: a.newNotebookEntry },
        { id: 'file.open', label: 'Open…', shortcut: 'Mod+O', run: a.openFile },
        { id: 'file.import', label: 'Import Sequences…', run: a.importSequences },
        { id: 'file.duplicate', label: 'Duplicate', run: a.duplicateItem, enabled: doc },
        { id: 'file.close', label: 'Close Tab', shortcut: 'Mod+W', run: a.closeTab, enabled: doc, separatorBefore: true },
        { id: 'file.save', label: 'Save', shortcut: 'Mod+S', enabled: !!a.saveNote, run: a.saveNote },
        { id: 'file.exportFasta', label: 'Export as FASTA…', run: a.exportFasta, enabled: doc, separatorBefore: true },
        { id: 'file.exportGenBank', label: 'Export as GenBank…', run: a.exportGenBank, enabled: doc },
      ],
    },
    {
      title: 'Edit',
      items: [
        { id: 'edit.undo', label: 'Undo', shortcut: 'Mod+Z', run: a.undo, enabled: ctx.canUndo },
        { id: 'edit.redo', label: 'Redo', shortcut: 'Mod+Shift+Z', run: a.redo, enabled: ctx.canRedo },
        { id: 'edit.copy', label: 'Copy', shortcut: 'Mod+C', run: a.copySelection, enabled: sel },
        { id: 'edit.paste', label: 'Paste Special…', shortcut: 'Mod+V', run: a.replaceSelection, enabled: doc },
        { id: 'edit.copyRevComp', label: 'Copy Reverse Complement', run: a.copyReverseComplement, enabled: sel, separatorBefore: true },
        { id: 'edit.copyComplement', label: 'Copy Complement', run: () => a.copyAs('complement'), enabled: sel },
        { id: 'edit.copyTranslation', label: 'Copy Translation', run: a.copyTranslation, enabled: sel },
        { id: 'edit.copyAsRna', label: 'Copy as RNA', run: () => a.copyAs('rna'), enabled: sel },
        { id: 'edit.copyAsCdna', label: 'Copy as cDNA', run: () => a.copyAs('cdna'), enabled: sel },
        { id: 'edit.find', label: 'Find…', shortcut: 'Mod+F', enabled: false, separatorBefore: true },
        { id: 'edit.selectAll', label: 'Select All', shortcut: 'Mod+A', run: a.selectAll, enabled: doc },
      ],
    },
    {
      title: 'View',
      items: [
        { id: 'view.sequence', label: 'Sequence Map', shortcut: 'Mod+1', run: () => a.setView('sequence'), checked: ctx.view === 'sequence' },
        { id: 'view.linear', label: 'Linear Map', shortcut: 'Mod+2', run: () => a.setView('linear'), checked: ctx.view === 'linear' },
        { id: 'view.map', label: 'Plasmid', shortcut: 'Mod+3', run: () => a.setView('map'), checked: ctx.view === 'map' },
        { id: 'view.split', label: 'Split View', run: () => a.setView('split'), checked: ctx.view === 'split', enabled: doc },
        { id: 'view.features', label: 'Annotations Panel', shortcut: 'Mod+4', run: () => a.setPanel('features'), checked: ctx.panel === 'features', separatorBefore: true },
        { id: 'view.primers', label: 'Primers Panel', shortcut: 'Mod+5', run: () => a.setPanel('primers'), checked: ctx.panel === 'primers' },
        { id: 'view.enzymes', label: 'Enzymes Panel', shortcut: 'Mod+6', run: () => a.setPanel('enzymes'), checked: ctx.panel === 'enzymes' },
        { id: 'view.alignments', label: 'Alignments Panel', shortcut: 'Mod+7', run: () => a.setPanel('alignments'), checked: ctx.panel === 'alignments' },
        { id: 'view.history', label: 'History Panel', shortcut: 'Mod+8', run: () => a.setPanel('history'), checked: ctx.panel === 'history' },
        { id: 'view.showEnzymes', label: 'Show Enzyme Sites', run: a.toggleShowEnzymes, checked: ctx.showEnzymes, separatorBefore: true },
        { id: 'view.uniqueOnly', label: 'Unique Cutters Only', run: a.toggleUniqueCutters, checked: ctx.onlyUniqueCutters },
        { id: 'view.frames', label: 'Show All Reading Frames', run: a.toggleShowFrames, checked: ctx.showFrames },
        { id: 'view.zoomIn', label: 'Zoom In', shortcut: 'Mod+Plus', enabled: false, separatorBefore: true },
        { id: 'view.zoomOut', label: 'Zoom Out', shortcut: 'Mod+Minus', enabled: false },
        { id: 'view.theme', label: ctx.theme === 'light' ? 'Dark Theme' : 'Light Theme', run: a.toggleTheme, separatorBefore: true },
      ],
    },
    {
      title: 'Sequence',
      items: [
        { id: 'seq.reverseComplement', label: 'Reverse Complement', run: a.reverseComplement, enabled: doc },
        { id: 'seq.setOrigin', label: 'Set Origin Here', run: a.setOrigin, enabled: sel && ctx.isCircular },
        { id: 'seq.topology', label: ctx.isCircular ? 'Make Linear' : 'Make Circular', run: a.toggleTopology, enabled: doc },
        { id: 'seq.insert', label: 'Insert Bases…', run: a.insertBases, enabled: doc, separatorBefore: true },
        { id: 'seq.delete', label: 'Delete Selected Bases', run: a.deleteSelection, enabled: sel },
        { id: 'seq.replace', label: 'Replace Selection…', run: a.replaceSelection, enabled: sel },
        { id: 'seq.translate', label: 'Translate Selection', run: a.copyTranslation, enabled: sel, separatorBefore: true },
        { id: 'seq.toProtein', label: 'Translate to Protein…', run: a.translateToProtein, enabled: doc },
      ],
    },
    {
      title: 'Enzymes',
      items: [
        { id: 'enz.chooseSet', label: 'Choose Enzyme Set…', run: a.chooseEnzymeSet, enabled: doc },
        { id: 'enz.unique', label: 'Show Unique Cutters', run: a.toggleUniqueCutters, checked: ctx.onlyUniqueCutters },
        { id: 'enz.hide', label: 'Hide All Sites', run: a.toggleShowEnzymes, checked: !ctx.showEnzymes },
        { id: 'enz.simulateGel', label: 'Simulate Agarose Gel…', run: a.simulateGel, enabled: doc, separatorBefore: true },
      ],
    },
    {
      title: 'Features',
      items: [
        { id: 'feat.add', label: 'Create Annotation from Selection…', run: a.addFeatureFromSelection, enabled: sel },
        { id: 'feat.detectCommon', label: 'Detect Common Features…', run: a.detectFeatures, enabled: doc, separatorBefore: true },
      ],
    },
    {
      title: 'Primers',
      items: [
        { id: 'prim.add', label: 'Create Primer from Selection…', run: a.addPrimerFromSelection, enabled: sel },
        { id: 'prim.attach', label: 'Attach from Primer Sheet…', run: a.attachPrimers, enabled: doc },
        { id: 'prim.design', label: 'Design Primers…', run: a.designPrimers, enabled: doc },
        { id: 'prim.wizard', label: 'Primer Wizard…', run: a.primerWizard, enabled: doc },
        { id: 'prim.checkBinding', label: 'Check Binding Sites', run: () => a.setPanel('primers'), enabled: doc, separatorBefore: true },
        { id: 'prim.repository', label: 'Import Primers…', run: a.importPrimers, separatorBefore: true },
        { id: 'prim.exportOrder', label: 'Export Order List…', run: a.exportPrimers },
      ],
    },
    {
      title: 'Actions',
      items: [
        { id: 'act.restriction', label: 'Restriction Cloning…', run: a.restrictionClone, enabled: doc },
        { id: 'act.gibson', label: 'Gibson Assembly…', run: a.gibsonAssembly, enabled: doc },
        { id: 'act.goldenGate', label: 'Golden Gate Assembly…', run: a.goldenGateAssembly, enabled: doc },
      ],
    },
    {
      title: 'Tools',
      items: [
        { id: 'tool.align', label: 'Align Sequencing Reads…', run: a.alignReads, enabled: doc },
        { id: 'tool.compare', label: 'Compare Sequences…', run: a.compareSequences, enabled: doc },
        { id: 'tool.orf', label: 'Find Open Reading Frames…', run: a.findOrfs, enabled: doc },
        { id: 'tool.crispr', label: 'Design CRISPR Guides…', run: a.designGuides, enabled: doc },
        { id: 'tool.codon', label: 'Optimise Codons…', run: a.optimizeCodons, enabled: doc },
        { id: 'tool.chromatogram', label: 'Import Chromatogram…', run: a.alignReads, enabled: doc, separatorBefore: true },
        { id: 'tool.palette', label: 'Command Palette', shortcut: 'Mod+K', run: a.openPalette, separatorBefore: true },
      ],
    },
    {
      title: 'Help',
      items: [
        { id: 'help.docs', label: 'Documentation', enabled: false },
        { id: 'help.shortcuts', label: 'Keyboard Shortcuts', enabled: false },
        { id: 'help.about', label: 'About Ligate', enabled: false, separatorBefore: true },
      ],
    },
  ];
}

const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform ?? '');

/** Render a portable shortcut in the symbols this platform uses. */
export function formatShortcut(shortcut: string): string {
  const parts = shortcut.split('+').map((part) => {
    if (part === 'Mod') return isMac ? '\u2318' : 'Ctrl';
    if (part === 'Shift') return isMac ? '\u21e7' : 'Shift';
    if (part === 'Alt') return isMac ? '\u2325' : 'Alt';
    if (part === 'Plus') return '+';
    if (part === 'Minus') return '\u2212';
    return part;
  });
  return isMac ? parts.join('') : parts.join('+');
}

/** True when a keyboard event matches a portable shortcut. */
export function matchesShortcut(e: KeyboardEvent, shortcut: string): boolean {
  const parts = shortcut.split('+');
  const key = parts[parts.length - 1] ?? '';
  const wantMod = parts.includes('Mod');
  const wantShift = parts.includes('Shift');
  const wantAlt = parts.includes('Alt');
  const mod = isMac ? e.metaKey : e.ctrlKey;
  if (mod !== wantMod || e.shiftKey !== wantShift || e.altKey !== wantAlt) return false;
  const pressed = e.key.length === 1 ? e.key.toUpperCase() : e.key;
  if (key === 'Plus') return pressed === '+' || pressed === '=';
  if (key === 'Minus') return pressed === '-';
  return pressed === key.toUpperCase();
}

/** Every command, flattened, for the command palette. */
export function allCommands(menus: Menu[]): Array<Command & { menu: string }> {
  return menus.flatMap((menu) => menu.items.map((item) => ({ ...item, menu: menu.title })));
}
