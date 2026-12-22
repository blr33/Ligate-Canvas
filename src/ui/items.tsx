import {LinkPicker,markdown} from './NoteExtras';
import { methionineStyle } from './translationMarker';
import {NoteImage,readImage} from './NoteImage';
import { useStore } from '../state/store';
import { NoteTable } from './NoteTable';
import { dateLabel, NoteOutput } from './NotePrint';
import { RichText, TextTools } from './RichText';
import { saveNote } from './noteFile';
import { useMemo, useState, useRef, useEffect } from 'react';
import {
  AMINO_ACIDS, composition, extinctionCoefficient, hydrophobicFraction, isoelectricPoint,
  molecularWeight, normalizeProtein, RESIDUE_CLASS_COLORS, residueCount,
} from '../core/protein';
import { asForm, type SequenceForm } from '../core/edit';
import { normalizeSeq, reverseComplement, subsequence, translate } from '../core/sequence';
import { findOrfs } from '../core/orf';
import {
  isDna, isNotebook, isProtein, MOLECULE_LABELS, moleculeOf,
  type DnaSequence, type Item, type MoleculeType, type NoteBlock, type NotebookEntry,
  type ProteinSequence, type Strand,
} from '../core/types';
import type { Selection } from '../state/store';
import { formatBases } from './geometry';
import Modal, { buttonClass, inputClass, primaryButtonClass } from './Modal';

/** What a "New" can make. Notebook entries first, as in a lab notebook app. */
export type NewItemKind = 'notebook' | MoleculeType | 'protein';

const NEW_ITEM_CHOICES: Array<{ kind: NewItemKind; label: string; note: string }> = [
  { kind: 'notebook', label: 'Notebook entry', note: 'Dated free text, linked to the sequences it is about.' },
  { kind: 'plasmid', label: 'Plasmid', note: 'Circular double-stranded DNA.' },
  { kind: 'linear', label: 'Linear DNA', note: 'A fragment, insert or PCR product.' },
  { kind: 'oligo', label: 'Oligo', note: 'A short single strand, such as a primer.' },
  { kind: 'rna', label: 'RNA', note: 'Single-stranded RNA.' },
  { kind: 'part', label: 'Part', note: 'A reusable linear DNA fragment.' },
  { kind: 'protein', label: 'Protein', note: 'An amino acid sequence.' },
];

export function NewItemDialog({ onClose, onCreate, initialKind='plasmid', initialText='' }: {
  initialKind?: NewItemKind;
  initialText?: string;
  onClose: () => void;
  onCreate: (kind: NewItemKind, name: string, text: string) => void;
}) {
  const [kind, setKind] = useState<NewItemKind>(initialKind);
  const [name, setName] = useState('');
  const [text, setText] = useState(initialText);

  const isNote = kind === 'notebook';
  const cleaned = isNote ? text : kind === 'protein' ? normalizeProtein(text) : kind==='rna' ? normalizeSeq(text).replaceAll('T','U') : normalizeSeq(text);
  const placeholderName = isNote ? 'Untitled entry' : kind === 'protein' ? 'Untitled protein' : 'Untitled';

  return (
    <Modal
      title="New"
      onClose={onClose}
      footer={
        <>
          <button className={buttonClass} onClick={onClose}>Cancel</button>
          <button
            className={primaryButtonClass}
            onClick={() => { onCreate(kind, name.trim() === '' ? placeholderName : name.trim(), cleaned); onClose(); }}
          >
            Create
          </button>
        </>
      }
    >
      <ul className="mb-3 grid grid-cols-1 gap-1.5 sm:grid-cols-2">
        {NEW_ITEM_CHOICES.map((choice) => (
          <li key={choice.kind}>
            <button
              className={[
                'w-full rounded border px-3 py-2 text-left',
                kind === choice.kind ? 'border-teal bg-teal/10' : 'border-current/15 hover:bg-current/5',
              ].join(' ')}
              aria-pressed={kind === choice.kind}
              onClick={() => setKind(choice.kind)}
            >
              <span className="block font-medium">{choice.label}</span>
              <span className="block opacity-60">{choice.note}</span>
            </button>
          </li>
        ))}
      </ul>

      <label className="mb-3 block">
        <span className="mb-1 block opacity-65">Name</span>
        <input className={inputClass} value={name} autoFocus placeholder={placeholderName}
               onChange={(e) => setName(e.target.value)} />
      </label>

      <label className="block">
        <span className="mb-1 block opacity-65">
          {isNote ? 'First lines (optional)' : kind === 'protein' ? 'Residues (optional)' : 'Bases (optional)'}
        </span>
        <textarea
          className={`${inputClass} h-28 ${isNote ? '' : 'font-mono'}`}
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder={isNote ? 'What you did, and why.' : 'Paste a sequence, or leave this empty and type it later.'}
        />
      </label>
      {!isNote && cleaned.length > 0 && (
        <p className="mt-1 opacity-60">
          {kind === 'protein'
            ? `${residueCount(cleaned)} residues.`
            : `${formatBases(cleaned.length)} bases.`}
        </p>
      )}
    </Modal>
  );
}

/** Translate a stretch of DNA into a protein item of its own. */
export function TranslateDialog({ doc, selection, onClose, onCreate }: {
  doc: DnaSequence;
  selection: Selection | null;
  onClose: () => void;
  onCreate: (protein: {
    name: string;
    seq: string;
    translatedFrom: { documentId: string; documentName: string; start: number; end: number; strand: Strand };
  }) => void;
}) {
  const orfs = useMemo(() => findOrfs(doc, { minAminoAcids: 30 }).slice(0, 40), [doc]);
  const [source, setSource] = useState<string>(selection ? 'selection' : orfs.length > 0 ? 'orf0' : 'whole');
  const [frame, setFrame] = useState(0);
  const [stopAtStop, setStopAtStop] = useState(true);
  const [name, setName] = useState('');

  const region = useMemo(() => {
    if (source === 'selection' && selection) {
      return { start: selection.start, end: selection.end, strand: selection.strand, label: 'the selection' };
    }
    if (source === 'whole') {
      return { start: 0, end: doc.seq.length, strand: 1 as Strand, label: 'the whole sequence' };
    }
    const orf = source.startsWith('orf') ? orfs[Number(source.slice(3))] : undefined;
    if (orf) return { start: orf.start, end: orf.end, strand: orf.strand, label: `ORF at ${orf.start + 1}` };
    return { start: 0, end: doc.seq.length, strand: 1 as Strand, label: 'the whole sequence' };
  }, [source, selection, doc, orfs]);

  const dna = useMemo(() => {
    const bases = subsequence(doc, region.start, region.end);
    const oriented = region.strand === 1 ? bases : reverseComplement(bases);
    return oriented.slice(frame);
  }, [doc, region, frame]);

  const full = useMemo(() => translate(dna), [dna]);
  const stop = stopAtStop ? full.indexOf('*') : -1;
  const protein = stop === -1 ? full : full.slice(0, stop);
  const preview = stop === -1 ? full : full.slice(0, stop + 1);

  const suggested = `${doc.name} protein`;

  return (
    <Modal
      title="Translate"
      onClose={onClose}
      footer={
        <>
          <button className={buttonClass} onClick={onClose}>Cancel</button>
          <button
            className={primaryButtonClass}
            disabled={protein.length === 0}
            onClick={() => {
              onCreate({
                name: name.trim() === '' ? suggested : name.trim(),
                seq: protein,
                translatedFrom: {
                  documentId: doc.id, documentName: doc.name,
                  start: region.start, end: region.end, strand: region.strand,
                },
              });
              onClose();
            }}
          >
            Create protein
          </button>
        </>
      }
    >
      <label className="mb-3 block">
        <span className="mb-1 block opacity-65">Translate · {region.strand===1?'Forward':'Reverse'} strand</span>
        <select className={inputClass} value={source} onChange={(e) => setSource(e.target.value)}>
          {selection && (
            <option value="selection">
              {`The selection, bases ${selection.start + 1}\u2013${selection.end}`}
            </option>
          )}
          <option value="whole">{`The whole sequence, ${formatBases(doc.seq.length)} bases`}</option>
          {orfs.map((orf, i) => (
            <option key={`orf${i}`} value={`orf${i}`}>
              {`Open reading frame, bases ${orf.start + 1}\u2013${orf.end} on the ${orf.strand === 1 ? 'forward' : 'reverse'} strand`}
            </option>
          ))}
        </select>
      </label>

      <div className="mb-3 flex items-center gap-4">
        <label className="flex items-center gap-2">
          <span className="opacity-65">Start at base</span>
          <select className="rounded border border-current/20 bg-transparent px-2 py-1"
                  value={frame} onChange={(e) => setFrame(Number(e.target.value))}>
            <option value={0}>1</option>
            <option value={1}>2</option>
            <option value={2}>3</option>
          </select>
        </label>
        <label className="flex items-center gap-2">
          <input type="checkbox" checked={stopAtStop} onChange={(e) => setStopAtStop(e.target.checked)} />
          <span>Stop at the first stop codon</span>
        </label>
      </div>

      <label className="mb-3 block">
        <span className="mb-1 block opacity-65">Name</span>
        <input className={inputClass} value={name} placeholder={suggested} onChange={(e) => setName(e.target.value)} />
      </label>

      <p className="mb-1 opacity-65">
        {protein.length === 0
          ? `Nothing to translate from ${region.label}.`
          : `${protein.length} residues from ${region.label}, ${formatBases(dna.length)} bases read in frame.`}
      </p>
      <pre className="max-h-32 overflow-auto rounded border border-current/10 bg-current/3 p-2 font-mono text-[11px] whitespace-pre-wrap break-all">
        {preview ? preview.split(/(M)/).map((part, i) => part === 'M'
          ? <span key={i} style={methionineStyle} title="Methionine">M</span>
          : part) : '—'}
      </pre>
    </Modal>
  );
}

const RESIDUES_PER_BLOCK = 10;
const BLOCKS_PER_LINE = 6;

/** The protein itself: residues in blocks of ten, with the numbers down the side. */
export function ProteinView({ protein, colored }: { protein: ProteinSequence; colored: boolean }) {
  const perLine = RESIDUES_PER_BLOCK * BLOCKS_PER_LINE;
  const seq = protein.seq;
  const lines: number[] = [];
  for (let i = 0; i < Math.max(seq.length, 1); i += perLine) lines.push(i);

  const stats = useMemo(() => ({
    residues: residueCount(seq),
    mass: molecularWeight(seq),
    pi: isoelectricPoint(seq),
    extinction: extinctionCoefficient(seq),
    hydrophobic: hydrophobicFraction(seq),
  }), [seq]);

  return (
    <div className="flex h-full flex-col">
      <dl className="flex flex-wrap gap-x-6 gap-y-1 border-b border-current/10 px-4 py-2 text-[11px]">
        <Stat label="Residues" value={stats.residues.toLocaleString()} />
        <Stat label="Mass" value={`${(stats.mass / 1000).toFixed(2)} kDa`} />
        <Stat label="Isoelectric point" value={`pH ${stats.pi.toFixed(2)}`} />
        <Stat label="ε at 280 nm" value={`${stats.extinction.reduced.toLocaleString()} M⁻¹cm⁻¹`} />
        <Stat label="Hydrophobic" value={`${Math.round(stats.hydrophobic * 100)}%`} />
      </dl>
      {protein.translatedFrom && (
        <p className="border-b border-current/10 px-4 py-1.5 text-[11px] opacity-65">
          {`Translated from ${protein.translatedFrom.documentName}, bases ${protein.translatedFrom.start + 1}\u2013${protein.translatedFrom.end} on the ${protein.translatedFrom.strand === 1 ? 'forward' : 'reverse'} strand.`}
        </p>
      )}
      <div className="min-h-0 flex-1 overflow-auto px-4 py-3 font-mono text-[12px]">
        {seq.length === 0 && <p className="font-sans opacity-60">This protein has no residues yet.</p>}
        {lines.map((start) => (
          <div key={start} className="flex gap-3 leading-6">
            <span className="w-12 shrink-0 text-right opacity-40">{start + 1}</span>
            <span>
              {chunk(seq.slice(start, start + perLine), RESIDUES_PER_BLOCK).map((block, i) => (
                <span key={i} className="mr-2">
                  {[...block].map((ch, j) => (
                    <span
                      key={j}
                      title={ch === 'M' ? 'Methionine' : undefined}
                      style={ch === 'M'
                        ? methionineStyle
                        : colored && AMINO_ACIDS[ch]
                        ? { color: RESIDUE_CLASS_COLORS[AMINO_ACIDS[ch]!.class] }
                        : undefined}
                      className={ch === '*' ? 'text-coral' : undefined}
                    >
                      {ch}
                    </span>
                  ))}
                </span>
              ))}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}

/** How often each residue occurs, and what kind of side chain it has. */
export function CompositionView({ protein }: { protein: ProteinSequence }) {
  const rows = useMemo(() => composition(protein.seq), [protein.seq]);
  const most = rows[0]?.count ?? 1;
  if (rows.length === 0) return <p className="p-4 text-[12px] opacity-60">No residues to count.</p>;
  return (
    <div className="h-full overflow-auto px-4 py-3 text-[12px]">
      <table className="w-full max-w-xl">
        <thead className="text-left opacity-55">
          <tr><th className="py-1">Residue</th><th>Side chain</th><th className="text-right">Count</th><th className="text-right">Share</th><th className="w-40" /></tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.code} className="border-t border-current/8">
              <td className="py-1"><span className="font-mono">{row.code}</span> <span className="opacity-60">{row.name}</span></td>
              <td className="capitalize opacity-70">{row.class}</td>
              <td className="text-right tabular-nums">{row.count}</td>
              <td className="text-right tabular-nums">{(row.fraction * 100).toFixed(1)}%</td>
              <td>
                <span className="block h-2 rounded-sm" style={{
                  width: `${(row.count / most) * 100}%`,
                  background: RESIDUE_CLASS_COLORS[row.class],
                }} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** A notebook entry: when it was written, what was done, and what it is about. */
export function NotebookView({ entry, items, onChange, onOpen }: {
  entry: NotebookEntry;
  items: Item[];
  onChange: (change: (n: NotebookEntry) => NotebookEntry) => void;
  onOpen: (id: string) => void;
}) {
  const area = useRef<HTMLDivElement>(null);
  const [selecting,setSelecting]=useState(false);
  const [checked,setChecked] = useState<string[]>([]);
  const [output,setOutput] = useState<{blocks:NoteBlock[]; partial:boolean; fragment?:string} | null>(null);
  const [notice,setNotice] = useState('');
  function preview(partial: boolean) {
    setNotice('');
    if (!partial) return setOutput({blocks:entry.blocks,partial});
    const selection = window.getSelection();
    if (selection?.rangeCount && !selection.isCollapsed) {
      const range = selection.getRangeAt(0);
      const parent = range.commonAncestorContainer;
      const box = (parent instanceof Element ? parent : parent.parentElement)?.closest('.note-text');
      if (box && area.current?.contains(box)) {
        const fragment = document.createElement('div');
        // cloneContents omits formatting inherited from a shared ancestor.
        let content: Node = range.cloneContents();
        let ancestor = parent instanceof Element ? parent : parent.parentElement;
        while (ancestor && ancestor !== box) {
          const wrapper = ancestor.cloneNode(false);
          wrapper.appendChild(content);
          content = wrapper;
          ancestor = ancestor.parentElement;
        }
        fragment.append(content);
        return setOutput({blocks:[],partial,fragment:fragment.innerHTML});
      }
    }
    const blocks = entry.blocks.filter(b=>checked.includes(b.id));
    if (blocks.length) setOutput({blocks,partial});
    else setSelecting(true);
  }
  useEffect(()=>{
    function shortcut(e:KeyboardEvent) {
      if (!(e.metaKey || e.ctrlKey) || output) return;
      if (e.key.toLowerCase()==='p') { e.preventDefault(); preview(e.shiftKey); }
      if (e.key.toLowerCase()==='s' && !e.defaultPrevented) { e.preventDefault(); saveNote(entry); }
    }
    window.addEventListener('keydown',shortcut);
    return ()=>window.removeEventListener('keydown',shortcut);
  });
  const [pick,setPick]=useState(false);
  const pending=useRef<Range|null>(null);
  const linkable = items.filter((i) => i.id!==entry.id);
  const templateKey='canvas.noteTemplate';
  function saveTemplate(){
    try{
      const blocks=entry.blocks.filter(b=>b.kind!=='image');
      localStorage.setItem(templateKey,JSON.stringify(blocks));
      setNotice('Text, dates and tables saved as a template on this device.');
    }catch{setNotice('Template could not be saved.');}
  }
  function useTemplate(){
    setMenu(null);
    try{
      const blocks:NoteBlock[]=JSON.parse(localStorage.getItem(templateKey)??'[]');
      if(!blocks.length){setNotice('Save a template from Note actions first.');return;}
      setBlocks(old=>[...old,...blocks.map(b=>({...b,id:newBlockId()}))]);
    }catch{setNotice('Template unavailable.');}
  }
  const linked = entry.links
    .map((id) => linkable.find((i) => i.id === id))
    .filter((i) => i !== undefined);

  const setBlocks = (change: (blocks: NoteBlock[]) => NoteBlock[]) =>
    onChange((n) => ({ ...n, blocks: change(n.blocks) }));

  const [menu,setMenu]=useState<'insert'|'file'|'more'|'color'|null>(null);
  const bar=useRef<HTMLDivElement>(null);
  useEffect(()=>{
    function away(e:PointerEvent){if(!bar.current?.contains(e.target as Node))setMenu(null);}
    function esc(e:KeyboardEvent){if(e.key==='Escape')setMenu(null);}
    document.addEventListener('pointerdown',away);
    document.addEventListener('keydown',esc);
    return ()=>{document.removeEventListener('pointerdown',away);document.removeEventListener('keydown',esc);};
  },[]);
  const addBlock = (block: NoteBlock) => {
    setMenu(null);
    setBlocks(blocks=>[...blocks,block]);
    requestAnimationFrame(()=>{
      const last=area.current?.querySelector<HTMLElement>('[data-block]:last-child');
      if (last?.contains(document.activeElement)) return;
      last?.scrollIntoView({block:'nearest'});
      last?.querySelector<HTMLElement>('.note-text, input:not([type=checkbox])')?.focus();
    });
  };
  async function insertImages(files:File[],after?:string){
    setMenu(null);setNotice('');
    try{
      const images=await Promise.all(files.map(file=>readImage(file,newBlockId())));
      setBlocks(blocks=>{
        const index=after?blocks.findIndex(b=>b.id===after):-1;
        const anchor=blocks[index];
        const at=index<0?blocks.length:anchor?.kind==="text"&&!anchor.text&&!anchor.html?index:index+1;
        return [...blocks.slice(0,at),...images,...blocks.slice(at)];
      });
      requestAnimationFrame(()=>{
        const inserted=area.current?.querySelector<HTMLElement>('[data-block="'+images[0]!.id+'"]');
        inserted?.scrollIntoView({block:'nearest'});
        inserted?.querySelector<HTMLInputElement>('input[aria-label="Image caption"]')?.select();
      });
    }catch(error){setNotice(error instanceof Error?error.message:'Could not read image.');}
  }
  const row='block w-full cursor-pointer px-3 py-1.5 text-left hover:bg-teal/10';
  const pop='absolute left-0 top-full z-30 mt-1 w-48 rounded-md border border-current/10 bg-white py-1 shadow-lg dark:bg-navy-700';
  return (
    <div className="flex h-full flex-col">
      <div ref={bar} className="canvas-format flex flex-wrap items-center gap-1 border-b border-current/10 px-3 py-1.5 text-sm">
        <div className="relative">
          <button className="rounded px-2 py-1 hover:bg-current/5" data-hint="Print note (⌘P) · Save note (⌘S)" aria-label="Note actions" aria-expanded={menu==='file'}
            onMouseDown={e=>e.preventDefault()} onClick={()=>setMenu(menu==='file'?null:'file')} title="Save or print"><svg className="inline-block" width="16" height="16" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden><path d="M5 7V2h10v5M5 14H2V7h16v7h-3M5 11h10v7H5z"/></svg> ▾</button>
          {menu==='file' && <div className={pop} onMouseDown={e=>e.preventDefault()} onClick={()=>setMenu(null)}>
            <button className={row} data-hint="Save note (⌘S)" onClick={()=>saveNote(entry)}>Save note</button>
            <button className={row} onClick={()=>markdown(entry,items)}>Export Markdown</button>
            <button className={row} onClick={saveTemplate}>Save as template</button>
            <button className={row} data-hint="Print note (⌘P)" onClick={()=>preview(false)}>Print note</button>
            <button className={row} data-hint="Print selection (⌘⇧P)" onClick={()=>preview(true)}>Print selection{checked.length?' ('+checked.length+')':''}</button>

          </div>}
        </div>
        <HistoryButtons/>
        <div className="relative">
          <button className="rounded px-2 py-1 font-semibold hover:bg-current/5" aria-label="Insert" aria-expanded={menu==='insert'}
            onClick={()=>setMenu(menu==='insert'?null:'insert')}>Insert ▾</button>
          {menu==='insert' && <div className={pop}>
          <button className={row} onClick={()=>{
            const now = new Date();
            addBlock({id:newBlockId(),kind:'date',date:new Date(now.getTime()-now.getTimezoneOffset()*60000).toISOString().slice(0,10)});
          }}>Add date</button>
          <label className={row}>Add image
            <input className="sr-only" type="file" multiple accept="image/png,image/jpeg,image/webp,image/gif" onChange={e=>{
              const files=Array.from(e.target.files??[]);
              e.target.value='';
              if(files.length)void insertImages(files);
            }}/>
          </label>
          <button className={row} onClick={() => addBlock({ id: newBlockId(), kind: 'text', text: '' })}>
            Add text
          </button>
          <button className={row} onClick={() => addBlock(emptyTable())}>Add table</button>
          <button className={row} onClick={useTemplate}>Insert template</button>
          <button className={row} onClick={()=>{setMenu(null);pending.current=null;setPick(true);}}>Link record…</button>
        <select
          className="rounded border border-current/15 bg-transparent px-1.5 py-0.5"
          value=""
          aria-label="Link a sequence"
          onChange={(e) => {
            const id = e.target.value;setMenu(null);
            if (id !== '') onChange((n) => ({ ...n, links: n.links.includes(id) ? n.links : [...n.links, id] }));
          }}
        >
          <option value="">Link a sequence…</option>
          {linkable.filter((i) => !entry.links.includes(i.id)).map((i) => (
            <option key={i.id} value={i.id}>{i.name}</option>
          ))}
        </select>
          </div>}
        </div>
        <TextTools area={area} menu={menu} setMenu={setMenu}/>
      </div>
      {selecting&&<div className="flex items-center gap-3 bg-teal/10 px-4 py-2 text-xs">
        Choose blocks to print
        <button className="ml-auto" onClick={()=>{setSelecting(false);setChecked([]);}}>Cancel</button>
        <button className="font-medium disabled:opacity-45" disabled={!checked.length} onClick={()=>{
          setOutput({blocks:entry.blocks.filter(b=>checked.includes(b.id)),partial:true});
          setSelecting(false);setChecked([]);
        }}>Print selected blocks ({checked.length})</button>
      </div>}
      {notice && <p role="status" className="px-4 pt-2 text-xs">{notice}</p>}
      {output && <NoteOutput entry={{...entry,blocks:output.blocks}} links={linked.map(l=>l.name)}
        fragment={output.fragment} partial={output.partial} close={()=>setOutput(null)}/>}
      <div className="flex min-h-0 flex-1">
      {pick&&<LinkPicker items={linkable} close={()=>setPick(false)} choose={i=>{
        const range=pending.current;
        if(range&&range.startContainer.isConnected){
          const selection=window.getSelection();
          const el=range.startContainer.parentElement?.closest<HTMLElement>('.note-text');
          el?.focus();selection?.removeAllRanges();selection?.addRange(range);
          document.execCommand('insertText',false,'[['+i.name+']]');
        }
        onChange(n=>({...n,links:n.links.includes(i.id)?n.links:[...n.links,i.id]}));
        pending.current=null;setPick(false);
      }}/>}
      <div ref={area} onKeyDownCapture={e=>{
        if(!((e.target as HTMLElement).closest('.note-text'))||e.ctrlKey||e.metaKey||e.altKey)return;
        const sel=window.getSelection();
        if(!sel?.isCollapsed||!sel.rangeCount)return;
        const range=sel.getRangeAt(0).cloneRange();
        const node=range.startContainer;
        const before=node.nodeType===Node.TEXT_NODE?node.textContent?.slice(0,range.startOffset):'';
        if(e.key==='['&&before?.endsWith('[')){
          e.preventDefault();e.stopPropagation();
          range.setStart(node,range.startOffset-1);
          pending.current=range;setPick(true);
        }else if(e.key==='/'&&(!before||before.endsWith('\n'))){
          e.preventDefault();setMenu('insert');
          requestAnimationFrame(()=>bar.current?.querySelector<HTMLElement>('[aria-label="Insert"]')?.nextElementSibling?.querySelector('button')?.focus());
        }
      }} onPasteCapture={e=>{
        const files=Array.from(e.clipboardData.files).filter(file=>file.type.startsWith('image/'));
        if(!files.length)return;
        e.preventDefault();e.stopPropagation();
        void insertImages(files,(e.target as HTMLElement).closest<HTMLElement>('[data-block]')?.dataset.block);
      }} data-scroll-view className="min-h-0 flex-1 overflow-auto px-2 py-6">
        <div className="canvas-page mx-auto max-w-5xl px-[5%] pt-3 pb-32">
          <div className="mr-7 mb-4 flex items-center gap-2 border-b border-teal/70">
            <svg width="19" height="22" viewBox="0 0 18 22" fill="currentColor" className="shrink-0 opacity-30" aria-hidden><path d="M2 1h8v6h6v14H2zM11 1l5 5h-5z"/></svg>
            <input aria-label="Entry title" title={'Started '+formatWhen(entry.createdAt)+' · Edited '+formatWhen(entry.updatedAt)}
              className="min-w-0 flex-1 bg-transparent text-[32px] font-semibold tracking-tight outline-none"
              value={entry.name} placeholder="Untitled entry" onChange={e=>onChange(n=>({...n,name:e.target.value}))}/>
          </div>
          <p className="mb-6 ml-7 text-xs opacity-65">Started {formatWhen(entry.createdAt)} · Edited {formatWhen(entry.updatedAt)}</p>
          {entry.attachment&&<button className="mx-7 mb-4 text-sm text-teal hover:underline" onClick={()=>{
            const file=entry.attachment!;
            const bytes=Uint8Array.from(atob(file.data),c=>c.charCodeAt(0));
            const a=document.createElement('a');
            a.href=URL.createObjectURL(new Blob([bytes],{type:'application/octet-stream'}));
            a.download=file.name.split(/[\\/]/).at(-1)||'Attachment';
            a.click();setTimeout(()=>URL.revokeObjectURL(a.href),30000);
          }}>Download original · {entry.attachment.name}</button>}
          {linked.length>0 && <div className="mx-7 mb-3 flex flex-wrap gap-2 text-xs">
        {linked.map((item) => (
          <span key={item.id} className="flex items-center gap-1 rounded-full border border-current/15 py-0.5 pr-1 pl-2">
            <button className="hover:underline" onClick={() => onOpen(item.id)}>{item.name}</button>
            <button
              className="px-1 opacity-50 hover:opacity-100"
              aria-label={`Unlink ${item.name}`}
              onClick={() => onChange((n) => ({ ...n, links: n.links.filter((id) => id !== item.id) }))}
            >
              ×
            </button>
          </span>
        ))}
          </div>}
        {entry.blocks.map((block, index) => (
          <div key={block.id} data-block={block.id} className="group/block flex items-start gap-3.5">
          {selecting&&<input type="checkbox" className="mt-2 accent-teal" aria-label={'Select block '+(index+1)}
            checked={checked.includes(block.id)} onChange={e=>setChecked(e.target.checked ? [...checked,block.id] : checked.filter(id=>id!==block.id))}/>}
          {block.kind==='image'&&<small className="pt-3 opacity-70">Fig. {entry.blocks.slice(0,index+1).filter(b=>b.kind==='image').length}</small>}
          <BlockEditor
            block={block}
            onChange={(next) => setBlocks((blocks) => blocks.map((b) => (b.id === block.id ? next : b)))}
            onRemove={entry.blocks.length > 1
              ? () => { setChecked(checked.filter(id=>id!==block.id)); setBlocks((blocks) => blocks.filter((b) => b.id !== block.id)); }
              : undefined}
            onMoveUp={index > 0 ? () => setBlocks((blocks) => swap(blocks, index, index - 1)) : undefined}
          />
          </div>
        ))}
        </div>
      </div>
      <nav aria-label="Entry outline" className="canvas-outline">
        <h2>Outline</h2>
        {entry.blocks.map((block,i)=>{
          const label = block.kind==='text' ? block.text.trim().split('\n')[0] || 'Text'
            : block.kind==='date' ? dateLabel(block.date) : block.caption || (block.kind==='image'?'Image':'Table');
          return <button key={block.id} title={label} onClick={()=>{
            const target=area.current?.querySelectorAll('[data-block]')[i];
            target?.scrollIntoView({block:'start'});
          }}><small>{i+1}</small><span className="truncate">{label}</span></button>;
        })}
      </nav>
      </div>
    </div>
  );
}

function swap<T>(list: T[], a: number, b: number): T[] {
  const out = [...list];
  const first = out[a] as T;
  out[a] = out[b] as T;
  out[b] = first;
  return out;
}

let blockCounter = 0;
function newBlockId(): string {
  blockCounter += 1;
  return `block_${Date.now().toString(36)}_${blockCounter.toString(36)}`;
}

function emptyTable(): NoteBlock {
  return {
    id: newBlockId(),
    kind: 'table',
    caption: 'Results',
    header: ['Sample', 'Reading', 'Notes'],
    rows: [['', '', ''], ['', '', '']],
  };
}

function BlockEditor({ block, onChange, onRemove, onMoveUp }: {
  block: NoteBlock;
  onChange: (block: NoteBlock) => void;
  onRemove?: (() => void) | undefined;
  onMoveUp?: (() => void) | undefined;
}) {
  return (
    <div className="group relative mb-3 min-w-0 flex-1 pr-7">
      <div className="absolute top-0 right-0 flex gap-1 opacity-0 group-hover:opacity-100 focus-within:opacity-100">
        {onMoveUp && <button className="px-1 text-[11px]" aria-label="Move up" onClick={onMoveUp}>↑</button>}
        {onRemove && <button className="px-1 text-[11px]" aria-label="Remove block" onClick={onRemove}>×</button>}
      </div>
      {block.kind === 'date' ? (
        <div className="date-line">
          <label className="relative inline-flex items-center gap-1.5 rounded-full border border-current/20 bg-white px-2.5 py-1 text-xs font-medium focus-within:ring-1 dark:bg-navy">
            ▦ {dateLabel(block.date)}
            <input aria-label="Section date" className="absolute inset-0 w-full cursor-pointer opacity-0" type="date"
              onClick={e=>e.currentTarget.showPicker?.()} value={block.date} onChange={e=>{if(e.target.value) onChange({...block,date:e.target.value});}}/>
          </label>
        </div>
      ) : block.kind === 'image' ? (
        <NoteImage block={block} onChange={onChange}/>
      ) : block.kind === 'text' ? (
        <RichText block={block} onChange={onChange}/>
      ) : (
        <NoteTable block={block} onChange={onChange} />
      )}
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex gap-1.5">
      <dt className="opacity-55">{label}</dt>
      <dd className="tabular-nums">{value}</dd>
    </div>
  );
}

function chunk(text: string, size: number): string[] {
  const out: string[] = [];
  for (let i = 0; i < text.length; i += size) out.push(text.slice(i, i + size));
  return out;
}

function formatWhen(iso: string): string {
  const when = new Date(iso);
  if (Number.isNaN(when.getTime())) return 'at an unknown time';
  return when.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
}

/** The one-line description of an item, used in the sidebar. */
export function describeItem(item: Item): string {
  if (isProtein(item)) return `${residueCount(item.seq)} aa`;
  if (isNotebook(item)) return 'Entry';
  if (isDna(item)) return `${formatBases(item.seq.length)} bp`;
  return '';
}

export function itemTypeLabel(item: Item): string {
  if (isProtein(item)) return 'Protein';
  if (isNotebook(item)) return 'Notebook entry';
  return MOLECULE_LABELS[moleculeOf(item as DnaSequence)];
}

/**
 * Put bases into a sequence: paste them in as they are, or converted first.
 * This is the one dialog behind Insert Bases, Replace Selection and Paste
 * Special, because all three are the same edit with a different range.
 */
export function PasteBasesDialog({ mode, selection, onClose, onApply }: {
  mode: 'insert' | 'replace';
  selection: Selection | null;
  onClose: () => void;
  onApply: (bases: string, start: number, end: number) => void;
}) {
  const [text, setText] = useState('');
  const [form, setForm] = useState<SequenceForm>('bases');
  const [at, setAt] = useState(String((selection?.start ?? 0) + 1));

  const bases = useMemo(() => asForm(normalizeSeq(text), form === 'protein' ? 'bases' : form), [text, form]);
  const replacing = mode === 'replace' && selection !== null;
  const position = Math.max(0, Math.min(Number(at) - 1 || 0, Number.MAX_SAFE_INTEGER));

  return (
    <Modal
      title={replacing ? 'Replace selection' : 'Insert bases'}
      onClose={onClose}
      footer={
        <>
          <button className={buttonClass} onClick={onClose}>Cancel</button>
          <button
            className={primaryButtonClass}
            disabled={bases.length === 0}
            onClick={() => {
              if (replacing && selection) onApply(bases, selection.start, selection.end);
              else onApply(bases, position, position);
              onClose();
            }}
          >
            {replacing ? 'Replace' : 'Insert'}
          </button>
        </>
      }
    >
      <label className="mb-3 block">
        <span className="mb-1 block opacity-65">Bases</span>
        <textarea
          className={`${inputClass} h-28 font-mono`}
          aria-label="Bases to insert"
          autoFocus
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder="Paste a sequence here."
        />
      </label>
      <label className="mb-3 block">
        <span className="mb-1 block opacity-65">Treat what I pasted as</span>
        <select className={inputClass} value={form} onChange={(e) => setForm(e.target.value as SequenceForm)}>
          <option value="bases">DNA, as written</option>
          <option value="reverseComplement">DNA, and insert its reverse complement</option>
          <option value="complement">DNA, and insert its complement</option>
          <option value="cdna">RNA, and insert the cDNA</option>
        </select>
      </label>
      {!replacing && (
        <label className="mb-3 block">
          <span className="mb-1 block opacity-65">Insert before base</span>
          <input className={inputClass} value={at} inputMode="numeric" onChange={(e) => setAt(e.target.value)} />
        </label>
      )}
      <p className="opacity-65">
        {bases.length === 0
          ? 'Nothing to insert yet.'
          : replacing && selection
            ? `${formatBases(bases.length)} bases in place of bases ${selection.start + 1}\u2013${selection.end}.`
            : `${formatBases(bases.length)} bases before base ${position + 1}.`}
      </p>
      {bases.length > 0 && (
        <pre className="mt-1 max-h-24 overflow-auto rounded border border-current/10 bg-current/3 p-2 font-mono text-[11px] break-all whitespace-pre-wrap">
          {bases}
        </pre>
      )}
    </Modal>
  );
}

/** Paste in whole sequences: FASTA, GenBank, or bare bases. */
export function ImportDialog({ onClose, onImport }: {
  onClose: () => void;
  onImport: (name: string, text: string) => number;
}) {
  const [text, setText] = useState('');
  const [name, setName] = useState('');

  return (
    <Modal
      title="Import sequences"
      onClose={onClose}
      footer={
        <>
          <button className={buttonClass} onClick={onClose}>Cancel</button>
          <button
            className={primaryButtonClass}
            disabled={text.trim() === ''}
            onClick={() => { onImport(name.trim() === '' ? 'Imported' : name.trim(), text); onClose(); }}
          >
            Import
          </button>
        </>
      }
    >
      <p className="mb-3 opacity-65">
        Paste one or more sequences. FASTA and GenBank are read as they are; anything else is
        taken as bare bases. You can also drop files onto the file list.
      </p>
      <label className="mb-3 block">
        <span className="mb-1 block opacity-65">Name, if the text does not carry one</span>
        <input className={inputClass} value={name} placeholder="Imported" onChange={(e) => setName(e.target.value)} />
      </label>
      <textarea
        className={`${inputClass} h-48 font-mono`}
        aria-label="Sequences to import"
        autoFocus
        value={text}
        onChange={(e) => setText(e.target.value)}
        placeholder={'>my insert\nATGAGCAAAGGAGAAGAACTTTTC…'}
      />
    </Modal>
  );
}

export function HistoryButtons(){
  const store=useStore();
  return <>
          {(['Undo','Redo'] as const).map(label=>{
            const undo=label==='Undo';
            return <button key={label} aria-label={label} data-hint={undo?'Undo (⌘Z)':'Redo (⌘⇧Z)'}
              className="rounded p-1.5 enabled:hover:bg-current/10 disabled:opacity-30"
              disabled={undo?!store.canUndo():!store.canRedo()}
              onMouseDown={e=>e.preventDefault()} onClick={undo?store.undo:store.redo}>
              <svg width="16" height="16" viewBox="0 0 20 20" aria-hidden fill="none" stroke="currentColor"
                strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className={undo?'':'-scale-x-100'}>
                <path d="M7 3 2 8l5 5M3 8h9a5 5 0 0 1 5 5v3"/>
              </svg>
            </button>;
          })}
  </>;
}
