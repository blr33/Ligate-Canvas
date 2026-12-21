import {useSheetRange} from './SheetRange';
import {FieldCell,cellValue,useLibraryColumns} from './LibraryColumns';
import {ActionMenu} from './ActionMenu';
import {RepositoryDestination} from './RepositoryContext';
import { useMemo, useRef, useState } from 'react';
import { COMMON_ENZYMES, enzymeByName } from '../core/enzymes';
import { oligosToCsv, oligosToPrimers, splitLine, parseOligoTable } from '../core/oligos';
import { designPrimerPair, meltingTemp, type PrimerCandidate } from '../core/primers';
import { gcContent, normalizeSeq } from '../core/sequence';
import { sortByName } from '../core/sort';
import type { DnaSequence, Primer } from '../core/types';
import { useStore, type Selection } from '../state/store';
import { formatBases } from './geometry';
import Modal, { buttonClass, inputClass, primaryButtonClass } from './Modal';

/** A 5' tail added in front of the part of the primer that anneals. */
interface Tail {
  /** A restriction site to add, by enzyme name, or '' for none. */
  enzyme: string;
  /** Extra bases in front of the site, so the enzyme has somewhere to sit. */
  spacer: string;
  /** Anything else the person wants in front, such as an overhang. */
  extra: string;
}

const EMPTY_TAIL: Tail = { enzyme: '', spacer: 'AAAA', extra: '' };

function tailBases(tail: Tail): string {
  const site = tail.enzyme === '' ? '' : enzymeByName(tail.enzyme)?.site ?? '';
  return `${tail.extra}${tail.enzyme === '' ? '' : tail.spacer}${site}`.toUpperCase().replace(/[^ACGTRYSWKMBDHVN]/g, '');
}

type Step = 'region' | 'conditions' | 'review';

const STEP_TITLES: Record<Step, string> = {
  region: '1. What to amplify',
  conditions: '2. Conditions and tails',
  review: '3. Review and save',
};

/**
 * The guided way to make a primer pair: pick the region, set the conditions
 * and any 5' tails, then look at what you are about to order before saving it.
 */
export function PrimerWizard({ doc, selection, onClose, onAdd }: {
  doc: DnaSequence;
  selection: Selection | null;
  onClose: () => void;
  onAdd: (primers: Array<{ name: string; sequence: string; notes?: string }>, alsoToLibrary: boolean) => void;
}) {
  const [step, setStep] = useState<Step>('region');
  const [source, setSource] = useState<string>(selection ? 'selection' : 'whole');
  const [targetTm, setTargetTm] = useState(60);
  const [minLength, setMinLength] = useState(18);
  const [maxLength, setMaxLength] = useState(30);
  const [forwardTail, setForwardTail] = useState<Tail>(EMPTY_TAIL);
  const [reverseTail, setReverseTail] = useState<Tail>(EMPTY_TAIL);
  const [prefix, setPrefix] = useState(doc.name.replace(/\s+/g, '_'));
  const [toLibrary, setToLibrary] = useState(true);

  const region = useMemo(() => {
    if (source === 'selection' && selection) return { start: selection.start, end: selection.end };
    if (source.startsWith('feature:')) {
      const feature = doc.features.find((f) => f.id === source.slice('feature:'.length));
      if (feature) return { start: feature.start, end: feature.end };
    }
    return { start: 0, end: doc.seq.length };
  }, [source, selection, doc]);

  const pair = useMemo(
    () => designPrimerPair(doc, region.start, region.end, { targetTm, minLength, maxLength }),
    [doc, region.start, region.end, targetTm, minLength, maxLength],
  );

  const forward = pair ? `${tailBases(forwardTail)}${pair.forward.sequence}` : '';
  const reverse = pair ? `${tailBases(reverseTail)}${pair.reverse.sequence}` : '';

  const next: Record<Step, Step | null> = { region: 'conditions', conditions: 'review', review: null };
  const back: Record<Step, Step | null> = { region: null, conditions: 'region', review: 'conditions' };

  return (
    <Modal
      title={`Primer wizard \u2014 ${STEP_TITLES[step]}`}
      onClose={onClose}
      wide
      footer={
        <>
          <button className={buttonClass} onClick={onClose}>Cancel</button>
          {back[step] && (
            <button className={buttonClass} onClick={() => setStep(back[step] as Step)}>Back</button>
          )}
          {next[step] ? (
            <button className={primaryButtonClass} onClick={() => setStep(next[step] as Step)}>Next</button>
          ) : (
            <button
              className={primaryButtonClass}
              disabled={!pair}
              onClick={() => {
                if (!pair) return;
                const note = `Amplifies ${doc.name} ${region.start + 1}\u2013${region.end}.`;
                onAdd([
                  { name: `${prefix}_F`, sequence: forward, notes: note },
                  { name: `${prefix}_R`, sequence: reverse, notes: note },
                ], toLibrary);
                onClose();
              }}
            >
              Save both primers
            </button>
          )}
        </>
      }
    >
      {step === 'region' && (
        <>
          <label className="mb-3 block">
            <span className="mb-1 block opacity-65">Amplify</span>
            <select className={inputClass} value={source} onChange={(e) => setSource(e.target.value)}>
              {selection && (
                <option value="selection">
                  {`The selection, bases ${selection.start + 1}\u2013${selection.end}`}
                </option>
              )}
              <option value="whole">{`The whole of ${doc.name}, ${formatBases(doc.seq.length)} bp`}</option>
              {doc.features.map((f) => (
                <option key={f.id} value={`feature:${f.id}`}>
                  {`${f.name}, bases ${f.start + 1}\u2013${f.end}`}
                </option>
              ))}
            </select>
          </label>
          <p className="opacity-65">
            {`The product will be ${formatBases(region.end - region.start)} bp, from base ${region.start + 1} to base ${region.end}.`}
          </p>
        </>
      )}

      {step === 'conditions' && (
        <>
          <div className="mb-4 grid grid-cols-3 gap-3">
            <Number label="Melting temperature" value={targetTm} min={45} max={75} onChange={setTargetTm} />
            <Number label="Shortest" value={minLength} min={15} max={maxLength} onChange={setMinLength} />
            <Number label="Longest" value={maxLength} min={minLength} max={45} onChange={setMaxLength} />
          </div>
          <TailFields label="Forward primer 5′ tail" tail={forwardTail} onChange={setForwardTail} />
          <TailFields label="Reverse primer 5′ tail" tail={reverseTail} onChange={setReverseTail} />
          <p className="opacity-60">
            A tail is added in front of the bases that anneal, so it does not change where the primer binds.
            The spacer sits outside the site, because most enzymes cut poorly at the very end of a fragment.
          </p>
        </>
      )}

      {step === 'review' && (
        pair ? (
          <>
            <table className="mb-3 w-full text-left">
              <thead>
                <tr className="opacity-65">
                  <th className="py-1 pr-2 font-normal">Primer</th>
                  <th className="py-1 pr-2 font-normal">Sequence (5′ to 3′)</th>
                  <th className="py-1 pr-2 font-normal">Length</th>
                  <th className="py-1 pr-2 font-normal">GC</th>
                  <th className="py-1 font-normal">Tm of the annealing part</th>
                </tr>
              </thead>
              <tbody>
                {([['Forward', forward, pair.forward], ['Reverse', reverse, pair.reverse]] as Array<[string, string, PrimerCandidate]>)
                  .map(([label, full, candidate]) => (
                    <tr key={label} className="border-t border-current/10">
                      <td className="py-1 pr-2">{label}</td>
                      <td className="seq-mono py-1 pr-2 break-all">
                        {full.length > candidate.sequence.length && (
                          <span className="text-amber">{full.slice(0, full.length - candidate.sequence.length)}</span>
                        )}
                        {candidate.sequence}
                      </td>
                      <td className="py-1 pr-2">{full.length} nt</td>
                      <td className="py-1 pr-2">{(gcContent(full) * 100).toFixed(0)}%</td>
                      <td className="py-1">{candidate.tm.toFixed(1)} °C</td>
                    </tr>
                  ))}
              </tbody>
            </table>
            <p className="mb-3 opacity-65">
              {`Product ${formatBases(pair.productLength)} bp. The tails add ${forward.length - pair.forward.sequence.length + reverse.length - pair.reverse.sequence.length} bases to the ends.`}
            </p>
            <label className="mb-3 block">
              <span className="mb-1 block opacity-65">Name them</span>
              <input className={inputClass} value={prefix} onChange={(e) => setPrefix(e.target.value)} />
              <span className="mt-1 block text-[11px] opacity-55">{`Saved as ${prefix}_F and ${prefix}_R.`}</span>
            </label>
            <label className="mb-3 flex items-center gap-2">
              <input type="checkbox" checked={toLibrary} onChange={(e) => setToLibrary(e.target.checked)} />
              <span>Also keep them in the primer repository</span>
            </label>
            <RepositoryDestination enabled={toLibrary}/>
            {pair.warnings.length > 0 && (
              <ul className="list-disc pl-5 text-[11px] text-amber">
                {pair.warnings.map((w) => <li key={w}>{w}</li>)}
              </ul>
            )}
          </>
        ) : (
          <p className="text-coral">
            {`This region is too short, or has too many ambiguous bases, to design a pair for. Choose at least ${minLength * 2} clear bases.`}
          </p>
        )
      )}
    </Modal>
  );
}

function Number({ label, value, min, max, onChange }: {
  label: string; value: number; min: number; max: number; onChange: (n: number) => void;
}) {
  return (
    <label className="block">
      <span className="mb-1 block opacity-65">{label}</span>
      <input
        className={inputClass}
        type="number"
        min={min}
        max={max}
        value={value}
        onChange={(e) => onChange(Math.max(min, Math.min(max, globalThis.Number(e.target.value))))}
      />
    </label>
  );
}

function TailFields({ label, tail, onChange }: { label: string; tail: Tail; onChange: (t: Tail) => void }) {
  const bases = tailBases(tail);
  return (
    <fieldset className="mb-3 rounded border border-current/15 p-3">
      <legend className="px-1 opacity-65">{label}</legend>
      <div className="grid grid-cols-3 gap-3">
        <label className="block">
          <span className="mb-1 block opacity-65">Restriction site</span>
          <select className={inputClass} value={tail.enzyme} onChange={(e) => onChange({ ...tail, enzyme: e.target.value })}>
            <option value="">None</option>
            {COMMON_ENZYMES.map((enzyme) => (
              <option key={enzyme.name} value={enzyme.name}>{`${enzyme.name} (${enzyme.site})`}</option>
            ))}
          </select>
        </label>
        <label className="block">
          <span className="mb-1 block opacity-65">Spacer</span>
          <input className={`${inputClass} font-mono`} value={tail.spacer}
                 onChange={(e) => onChange({ ...tail, spacer: e.target.value })} />
        </label>
        <label className="block">
          <span className="mb-1 block opacity-65">Anything else in front</span>
          <input className={`${inputClass} font-mono`} value={tail.extra}
                 onChange={(e) => onChange({ ...tail, extra: e.target.value })} />
        </label>
      </div>
      <p className="mt-2 opacity-60">{bases === '' ? 'No tail.' : `Tail: ${bases} (${bases.length} bases).`}</p>
    </fieldset>
  );
}

/** Read a pasted or uploaded table of primers into the repository. */
export function ImportOligosDialog({ initial,existing,onClose, onImport }: {
  initial:string;
  existing:Primer[];
  onClose: () => void;
  onImport: (primers: Primer[]) => void;
}) {
  const [text, setText] = useState(initial);
  const [error,setError]=useState('');
  const [dragging,setDragging]=useState(false);
  const [source,setSource]=useState('');
  const [reading,setReading]=useState(false);
  const picker=useRef<HTMLInputElement>(null);
  const [mapping,mapColumns]=useState<{name:number;sequence:number}>();
  const first=text.split(/\r?\n/).find(line=>line.trim())??'';
  const headers=splitLine(first,first.includes('\t')?'\t':',');
  const table = useMemo(() => {
    const parsed=parseOligoTable(text,undefined,mapping);
    const seen=new Set(existing.map(p=>p.sequence));
    const names=new Set(existing.map(p=>p.name.toLowerCase()));
    const problems=[...parsed.problems];
    const rows=parsed.rows.filter(row=>{
      if(seen.has(row.sequence)){problems.push(row.name+' · Duplicate sequence skipped');return false;}
      seen.add(row.sequence);
      const original=row.name;
      for(let i=2;names.has(row.name.toLowerCase());i++)row.name=original+' '+i;
      if(row.name!==original)problems.push(original+' will be added as '+row.name);
      names.add(row.name.toLowerCase());
      return true;
    });
    return {...parsed,rows,problems};
  },[text,existing,mapping]);
  async function read(files:FileList){
    if (reading || !files.length) return;
    const file=files[0]!;
    if (files.length!==1) {setError('Drop one file at a time.');return;}
    if (!/\.(csv|tsv|txt)$/i.test(file.name)) {
      setError('Choose a CSV, TSV or TXT file, or paste cells below.');return;
    }
    setReading(true);
    try {
      const contents=await file.text();
      if (!contents.trim()) {setError('This file is empty. Choose another file.');return;}
      mapColumns(undefined);setText(contents);
      setSource(file.name);
      setError('');
    } catch {
      setError('Could not read this file.');
    } finally {
      setReading(false);
    }
  }

  return (
    <Modal
      title="Import primers"
      onClose={onClose}
      wide
      footer={
        <>
          <button className={buttonClass} onClick={onClose}>Cancel</button>
          <button
            className={primaryButtonClass}
            disabled={reading || !!error || table.rows.length === 0}
            onClick={() => { onImport(oligosToPrimers(table.rows)); onClose(); }}
          >
            {`Import ${table.rows.length} primer${table.rows.length === 1 ? '' : 's'}`}
          </button>
        </>
      }
    >
      <RepositoryDestination/>
      <input ref={picker} hidden type="file" accept=".csv,.tsv,.txt" onChange={e=>{
        if(e.target.files)void read(e.target.files);
        e.target.value='';
      }}/>
      <button type="button" data-file-drop aria-label="Browse CSV or TSV" aria-busy={reading}
        className={'my-3 flex w-full items-center justify-center gap-3 rounded-lg border border-dashed p-5 text-sm '+
          (dragging?'border-teal bg-teal/15':'border-current/30 bg-current/3 hover:border-teal hover:bg-teal/5')}
        onClick={()=>{if(!reading)picker.current?.click();}}
        onDragOver={e=>{e.preventDefault();e.stopPropagation();e.dataTransfer.dropEffect='copy';setDragging(true);}}
        onDragLeave={()=>setDragging(false)}
        onDrop={e=>{e.preventDefault();e.stopPropagation();setDragging(false);void read(e.dataTransfer.files);}}>
        <svg aria-hidden className="pointer-events-none text-teal" width="24" height="24" fill="none"
          viewBox="0 0 24 24" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round">
          <rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 9h18M3 14h18M9 9v11"/>
        </svg>
        <span className="pointer-events-none">{reading?'Reading file…':dragging?'Drop to preview':
          <>Drop a CSV or TSV here or <span className="font-medium text-teal underline">browse files</span></>}</span>
      </button>
      <p className="mb-2 break-all" role="status">{source ? 'Previewing '+source :
        'Or paste two columns from Excel or Google Sheets. Headers are optional.'}</p>
      {error&&<p className="mb-2 text-red-700 dark:text-red-300" role="alert">{error}</p>}
      <div className="grid grid-cols-[10rem_1fr] rounded-t border border-b-0 border-current/20 bg-current/5 font-medium">
        <span className="border-r border-current/15 px-2 py-1">Name</span><span className="px-2 py-1">Sequence (5′ → 3′)</span>
      </div>
      <textarea
        className={`${inputClass} h-24 rounded-t-none font-mono [tab-size:10rem]`}
        aria-label="Primer table"
        autoFocus
        value={text}
        readOnly={reading}
        onChange={(e) => {setError('');mapColumns(undefined);setSource('');setText(e.target.value);}}
        onDrop={async (e) => {
          const file = e.dataTransfer.files[0];
          if (file) { e.preventDefault(); e.stopPropagation();void read(e.dataTransfer.files); }
        }}
        placeholder="Paste cells here or drop a file"
      />
      {text.trim() !== '' && (
        <div className="mt-3">
          {headers.length>1&&<div className="mb-2 flex flex-wrap gap-3">
            <label><input type="checkbox" checked={!!mapping} onChange={e=>mapColumns(e.target.checked?{name:0,sequence:1}:undefined)}/> Map header columns</label>
            {mapping&&(['name','sequence'] as const).map(key=><label key={key}>{key} <select className="max-w-36" aria-label={'Map '+key} value={mapping[key]}
              onChange={e=>mapColumns({...mapping,[key]:+e.target.value})}>
              {headers.map((v,i)=><option key={i} value={i}>{i+1} · {v}</option>)}</select></label>)}
          </div>}
          {table.columns && (
            <p className="mb-2 opacity-65">
              {`Reading names from ${table.columns.name} and sequences from ${table.columns.sequence}.`}
            </p>
          )}
          <p className="mb-2">{table.rows.length} new · {table.problems.length} notices · Existing rows stay unchanged</p>
          {table.rows.length > 0 && (
            <table className="w-full text-left">
              <thead className="opacity-60">
                <tr><th className="py-1 font-normal">Name</th><th className="font-normal">Sequence</th><th className="font-normal">Length</th><th className="font-normal">Tm</th></tr>
              </thead>
              <tbody>
                {table.rows.slice(0, 12).map((row, i) => (
                  <tr key={i} className="border-t border-current/10">
                    <td className="py-1">{row.name}</td>
                    <td className="seq-mono break-all">{row.sequence}</td>
                    <td>{row.sequence.length} nt</td>
                    <td>{meltingTemp(row.sequence).toFixed(1)} °C</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          {table.rows.length > 12 && (
            <p className="mt-1 opacity-55">{`…and ${table.rows.length - 12} more.`}</p>
          )}
          {table.problems.length > 0 && (
            <ul className="mt-2 list-disc pl-5 text-amber">
              {table.problems.map((p,i) => <li key={i}>{p}</li>)}
            </ul>
          )}
        </div>
      )}
    </Modal>
  );
}

type DraftRow={key:number;name:string;sequence:string;notes:string;fields:Record<string,string>};
const blankRow=(key:number):DraftRow=>({key,name:'',sequence:'',notes:'',fields:{}});
const emptyRow=(row:DraftRow)=>!row.name&&!row.sequence&&!row.notes&&!Object.values(row.fields).some(Boolean);

export function PrimerLibrary({ scope, destinations, oligos, onAdd, onArrange, onImportText, onExport }: {
  scope:string;
  destinations:{id:string;name:string}[];
  oligos: Primer[];
  onAdd: (name: string, sequence: string,notes:string,fields:Record<string,string>) => void;
  onArrange: (ids:string[],manual:boolean) => void;
  onImportText: (text: string) => void;
  onExport: () => void;
}) {
  const [query, setQuery] = useState('');
  const columns=useLibraryColumns(scope,oligos,onArrange);
  const [filter,setFilter]=useState('');
  const [viewsOpen,showViews]=useState(false);
  const [title,setTitle]=useState('');
  const [replacement,replace]=useState('');
  const viewKey='canvas.sheet.views.'+scope;
  type View={title:string;query:string;filter:string;layout:typeof columns.layout};
  const [views,setViews]=useState<View[]>(()=>{
    try{return JSON.parse(localStorage.getItem(viewKey)??'[]');}catch{return [];}
  });
  function persist(list:View[]){
    setViews(list);
    try{localStorage.setItem(viewKey,JSON.stringify(list));}catch{setError('Views saved for this session only');}
  }
  const [menu,setMenu]=useState<{x:number;y:number;row:Primer}>();
  const [action,setAction]=useState<{kind:'Attach'|'Move'|'Delete';row:Primer;to:string}>();
  const store=useStore();
  const onChange=store.updateOligo;
  const options=action?.kind==='Attach'?store.documents.map(d=>({
    id:d.id,name:d.name,disabled:d.primers.some(p=>p.oligoId===action.row.id||p.sequence===action.row.sequence)
  })):destinations.filter(d=>d.id!==scope).map(d=>({...d,
    disabled:store.oligos.some(p=>(p.repositoryId??'')===d.id&&p.sequence===action?.row.sequence)
  }));
  function apply(){
    if(!action)return;
    const {kind,row,to}=action;
    if(kind==='Delete')store.removeOligo(row.id);
    else if(!options.some(o=>o.id===to&&!o.disabled))return;
    else if(kind==='Attach')store.usePrimerHere(row.id,to);
    else {
      onChange(row.id,{repositoryId:to||undefined,manualOrder:store.oligos.some(p=>(p.repositoryId??'')===to&&p.manualOrder)});
      store.say(row.name+' moved to '+options.find(o=>o.id===to)?.name);
    }
    setAction(undefined);
  }
  const [drafts,setDrafts]=useState([blankRow(0)]);
  const [moving,setMoving]=useState<number|null>(null);
  const [target,setTarget]=useState<number|null>(null);
  const manual=oligos.some(row=>row.manualOrder);
  const [expanded,setExpanded]=useState(false);
  const [error,setError]=useState('');
  const [dropping, setDropping] = useState(false);

  const shown = useMemo(() => {
    const needle = query.trim().toLowerCase();
    const matching = oligos.filter(
      (o) => filter?String(cellValue(o,filter)).toLowerCase().includes(needle):[o.name,o.sequence,o.notes??'',...Object.values(o.fields??{})].some(value=>value.toLowerCase().includes(needle)),
    );
    return manual?matching:sortByName(matching, (o) => o.name);
  }, [oligos, query, manual, filter]);

  const grid=useSheetRange(JSON.stringify([shown.map(p=>p.id),columns.visible.map(c=>c.key)]));
  function write(rows:Primer[],keys:string[],transform:(value:string,key:string)=>string){
    const changes=new Map<string,Pick<Primer,'notes'|'fields'>>();
    for(const row of rows){
      const patch:Pick<Primer,'notes'|'fields'>={};
      for(const key of keys){
        const value=transform(String(cellValue(row,key)),key);
        if(key==='notes')patch.notes=value;
        else if(key.startsWith('field:'))patch.fields={...(patch.fields??row.fields),[key.slice(6)]:value};
      }
      changes.set(row.id,patch);
    }
    store.updateMetadata(changes);
  }
  function move(from:number,to:number){
    if(from===to||to<0||to>=shown.length)return;
    columns.clearSort();
    const ids=shown.map(p=>p.id);
    ids.splice(to,0,ids.splice(from,1)[0]!);
    // Preserve filtered-out records in their existing slots.
    const visible=new Set(ids);
    const all=manual?oligos:sortByName(oligos,p=>p.name);
    let i=0;
    onArrange(all.map(row=>visible.has(row.id)?ids[i++]!:row.id),true);
  }
  function editDraft(key:number,changes:Partial<DraftRow>){
    setError('');
    setDrafts(previous=>{
      const next=previous.map(d=>d.key===key?{...d,...changes}:d);
      const last=next[next.length-1]!;
      if(!emptyRow(last))next.push(blankRow(last.key+1));
      else if(next.length>1 && next[next.length-2]!.key===key && emptyRow(next[next.length-2]!))next.pop();
      return next;
    });
  }
  function add(d:DraftRow){
    const clean=normalizeSeq(d.sequence).replace(/U/g,'T');
    if(!clean||!/^[ACGTURYSWKMBDHVN\s]+$/i.test(d.sequence)){setError('Check the sequence letters.');return;}
    if(oligos.some(p=>p.sequence===clean)){setError('This sequence already exists in this repository.');return;}
    onAdd(d.name.trim()||`Oligo ${oligos.length+1}`,clean,d.notes,d.fields);
    setDrafts(previous=>previous.filter(row=>row.key!==d.key));
    setError('');setQuery('');
  }

  return (
    <section
      aria-label="Repository spreadsheet"
      onKeyDown={e=>{
        if(e.defaultPrevented)return;
        if(e.key==='Escape'&&expanded){setExpanded(false);return;}
        if(!(e.target instanceof HTMLInputElement)||!e.target.closest('tbody'))return;
        const cell=e.target.closest('td')!;
        const row=cell.parentElement as HTMLTableRowElement;
        const step=e.key==='ArrowUp'||e.shiftKey?-1:1;
        if(['ArrowDown','ArrowUp','Enter'].includes(e.key)){
          const next=step===1?row.nextElementSibling:row.previousElementSibling;
          const target=next?.children[cell.cellIndex]?.querySelector('input');
          if(target){e.preventDefault();target.focus();target.select();}
        }
      }}
      onPaste={e=>{
        const text=e.clipboardData.getData('text/plain');
        if(!text.includes('\t')&&!/[\r\n]/.test(text.trim()))return;
        e.preventDefault();
        onImportText(text);
      }}
      className={`border-t border-current/10 ${expanded?'fixed inset-x-5 inset-y-12 z-[85] overflow-auto rounded-lg bg-white p-3 shadow-2xl ring-1 ring-current/15 dark:bg-navy-700':''} ${dropping ? 'bg-teal/10' : ''}`}
      onDragOver={(e) => { if (e.dataTransfer.types.includes('Files')) { e.preventDefault(); setDropping(true); } }}
      onDragLeave={() => setDropping(false)}
      onDrop={async (e) => {
        const file = e.dataTransfer.files[0];
        setDropping(false);
        if (!file) return;
        e.preventDefault();
        e.stopPropagation();
        if(!/\.(csv|tsv|txt)$/i.test(file.name)){setError('Use CSV, TSV or paste spreadsheet cells.');return;}
        try{onImportText(await file.text());setError('');}catch{setError('Could not read this file.');}
      }}
    >
      <header className="flex flex-wrap items-center gap-2 px-3 py-2">
        {expanded&&<div className="w-full"><RepositoryDestination/></div>}
        <input className="min-w-20 flex-1 rounded border border-current/15 bg-transparent px-2 py-1 text-xs outline-none focus:border-teal"
          placeholder="Search primers" aria-label="Search primers" value={query} onChange={e=>setQuery(e.target.value)}/>
        <button className={primaryButtonClass} onClick={()=>onImportText('')}>Bulk upload</button>
        <button aria-label={expanded?'Restore repository size':'Expand repository'} className="px-1 text-base" onClick={()=>setExpanded(!expanded)}>{expanded?'↙':'↗'}</button>
        <details className="relative" onBlur={e=>{if(!e.currentTarget.contains(e.relatedTarget))e.currentTarget.open=false;}}
          onKeyDown={e=>{if(e.key==='Escape')e.currentTarget.open=false;}}>
          <summary className="cursor-pointer list-none p-1" aria-label="Repository actions">•••</summary>
          <div className="absolute right-0 z-20 grid w-32 rounded border border-current/10 bg-white p-1 shadow-lg dark:bg-navy-700"
            onClick={e=>e.currentTarget.closest('details')!.open=false}>
            <button className="p-2 text-left hover:bg-current/5" onClick={()=>{columns.clearSort();onArrange(sortByName(oligos,p=>p.name).map(p=>p.id),false);}}>Sort by name</button>
            <button className="p-2 text-left hover:bg-current/5" onClick={()=>showViews(true)}>Filters & views</button>
            <button className="p-2 text-left hover:bg-current/5" onClick={columns.manage}>Manage columns</button>
            <button className="p-2 text-left hover:bg-current/5 disabled:opacity-40" disabled={!oligos.length} onClick={onExport}>Export CSV</button>
          </div>
        </details>
      </header>
      {(viewsOpen||filter)&&<div className="flex flex-wrap items-center gap-2 px-3 pb-2">
        <select aria-label="Search column" className="max-w-36" value={filter} onChange={e=>setFilter(e.target.value)}>
          <option value="">All columns</option>
          {columns.all.map(c=><option key={c.key} value={c.key}>{c.label}</option>)}
        </select>
        <select aria-label="Saved views" value="" onChange={e=>{
          const v=views[+e.target.value];if(v){setFilter(v.filter);setQuery(v.query);columns.save({...v.layout,types:columns.layout.types,extra:columns.layout.extra});}
        }}><option disabled value="">Saved views</option>{views.map((v,i)=><option key={v.title} value={i}>{v.title}</option>)}</select>
        <input className="w-28 border-b" placeholder="View name" value={title} onChange={e=>setTitle(e.target.value)}/>
        <button disabled={!title.trim()} onClick={()=>{
          persist([...views.filter(v=>v.title!==title.trim()),{title:title.trim(),filter,query,layout:columns.layout}]);setTitle('');
        }}>Save view</button>
        {views.some(v=>v.title===title.trim())&&<button onClick={()=>persist(views.filter(v=>v.title!==title.trim()))}>Delete view</button>}
        {query.trim()&&shown.length>0&&(filter==='notes'||filter.startsWith('field:')&&(columns.layout.types?.[filter]?.[0]??'Text')==='Text')&&<>
          <input className="w-28 border-b" placeholder="Replace with" value={replacement} onChange={e=>replace(e.target.value)}/>
          <button onClick={()=>{
            if(!window.confirm('Replace matches in '+shown.length+' rows?'))return;
            const pattern=new RegExp(query.trim().replace(/[.*+?^${}()|[\]\\]/g,'\\$&'),'gi');
            write(shown,[filter],value=>value.replace(pattern,()=>replacement));
          }}>Replace in {shown.length} rows</button>
        </>}
        <button aria-label="Clear filters" onClick={()=>{setQuery('');setFilter('');showViews(false);}}>×</button>
      </div>}
      {error&&<p className="px-3 py-1 text-red-600"  role="alert">{error}</p>}
      <div className="max-h-[55vh] overflow-auto border-y border-current/15">
      <table style={{tableLayout:'fixed',width:columns.total,minWidth:'100%'}} ref={grid.table} {...grid.events} data-frozen={expanded&&(columns.layout.frozen??true)}
        onKeyDown={e=>{
          const b=grid.bounds;
          if(b&&(e.metaKey||e.ctrlKey)&&e.key.toLowerCase()==='d'){
            e.preventDefault();e.stopPropagation();
            const keys=columns.visible.slice(b.left-1,b.right).map(c=>c.key);
            if(b.top===b.bottom||b.bottom>=shown.length||keys.some(k=>k!=='notes'&&!k.startsWith('field:'))){
              store.say('Select multiple saved rows in Notes or custom columns');return;
            }
            write(shown.slice(b.top+1,b.bottom+1),keys,(_,key)=>String(cellValue(shown[b.top]!,key)));
            store.say('Filled '+(b.bottom-b.top)+' rows');return;
          }
          grid.events.onKeyDown?.(e);
        }} tabIndex={-1} aria-label="Primer spreadsheet" className="w-full border-separate border-spacing-0 text-[12px] [&_td]:border-b [&_td]:border-r [&_td]:border-current/10 [&_input]:h-8 [&_input]:px-2 [&_input]:outline-none [&_input:focus]:ring-2 [&_input:focus]:ring-inset [&_input:focus]:ring-teal">
        {columns.colgroup}
        <thead className="sticky top-0 z-10 bg-slate-100 dark:bg-navy">{columns.header}</thead>
        <tbody>
          {shown.map((primer,index) => {
            return (
              <tr key={primer.id} className="hover:bg-current/5 focus-within:bg-teal/5"
                onContextMenu={e=>{e.preventDefault();e.stopPropagation();setMenu({x:e.clientX,y:e.clientY,row:primer});}}
                data-moving={moving===index}
                data-insert={moving!==null&&target===index&&moving!==index?(moving<index?'after':'before'):undefined}
                onDragOver={e=>{
                  if(moving===null)return;
                  e.preventDefault();e.stopPropagation();e.dataTransfer.dropEffect='move';setTarget(index);
                }}
                onDrop={e=>{
                  if(moving===null)return;
                  e.preventDefault();e.stopPropagation();move(moving,index);setMoving(null);setTarget(null);
                }}>
                <td className="px-2">
                  <button draggable aria-label={'Move '+primer.name}
                    onClick={e=>{const rect=e.currentTarget.getBoundingClientRect();setMenu({x:rect.right,y:rect.bottom,row:primer});}} title="Drag to move or press Alt + ↑ / ↓"
                    className="flex cursor-grab! items-center gap-1 opacity-65 hover:opacity-100" data-hint="Drag to move or press Alt + ↑ / ↓"
                    onDragStart={e=>{
                      e.dataTransfer.setData('application/x-ligate-row',primer.id);
                      e.dataTransfer.effectAllowed='move';setMoving(index);
                    }}
                    onDragEnd={()=>{setMoving(null);setTarget(null);}}
                    onKeyDown={e=>{
                      if(!e.altKey||!['ArrowUp','ArrowDown'].includes(e.key))return;
                      e.preventDefault();move(index,index+(e.key==='ArrowUp'?-1:1));
                    }}>
                    <span aria-hidden>⠿</span>{index+1}
                  </button>
                </td>
                {columns.visible.map(({key,label})=>{
                  const value=cellValue(primer,key);
                  const type=columns.layout.types?.[key];
                  if(type)return <td key={key}><FieldCell type={type} label={label+' of '+primer.name} value={String(value)}
                    change={v=>onChange(primer.id,{fields:{...primer.fields,[label]:v}})}/></td>;
                  if(['length','tm','date'].includes(key))return <td key={key} className="truncate px-2">
                    {key==='length'?value+' nt':key==='tm'?globalThis.Number(value).toFixed(1)+' °C':formatAdded(primer.addedAt)}
                  </td>;
                  return <td key={key}><input className={'w-full bg-transparent '+(key==='sequence'?'seq-mono':'')}
                    aria-label={(key==='sequence'?'Sequence':label)+' of '+primer.name}
                    value={value} onChange={e=>{
                      const text=e.target.value;
                      if(key==='sequence'){
                        if(/[^ACGTURYSWKMBDHVN\s]/i.test(text)){setError('Check the sequence letters.');return;}
                        setError('');onChange(primer.id,{sequence:normalizeSeq(text).replace(/U/g,'T')});
                      }else if(key.startsWith('field:'))onChange(primer.id,{fields:{...primer.fields,[label]:text}});
                      else onChange(primer.id,{[key]:text});
                    }}/></td>;
                })}
                <td/>
              </tr>
            );
          })}

          {drafts.map((draft,index)=>{
            const label=index===0?'New primer ':'Draft '+(index+1)+' ';
            const ready=!!draft.sequence.trim();
            return <tr key={'draft-'+draft.key} data-draft={draft.key}
              onBlur={e=>{
                if(!e.currentTarget.contains(e.relatedTarget)&&ready)add(draft);
              }}>
              <td className="px-2 text-center opacity-60">{shown.length+index+1}</td>
              {columns.visible.map(({key,label:heading})=>{
                if(key==='length')return <td key={key} className="px-2 opacity-60">{ready?draft.sequence.trim().length+' nt':''}</td>;
                if(key==='date'||key==='tm')return <td key={key}/>;
                const type=columns.layout.types?.[key];
                if(type)return <td key={key}><FieldCell type={type} label={label+heading} value={draft.fields[heading]??''}
                  change={v=>editDraft(draft.key,{fields:{...draft.fields,[heading]:v}})}/></td>;
                const custom=key.startsWith('field:');
                const value=custom?(Object.hasOwn(draft.fields,heading)?draft.fields[heading]:''):draft[key as 'name'|'sequence'|'notes'];
                return <td key={key}><input className={'w-full bg-transparent '+(key==='sequence'?'seq-mono':'')}
                  placeholder={key==='name'?'New primer name':key==='sequence'?'Paste its bases':undefined}
                  aria-label={label+(custom?heading:key)} value={value}
                  onChange={e=>editDraft(draft.key,custom?{fields:{...draft.fields,[heading]:e.target.value}}:{[key]:e.target.value})}/></td>;
              })}
              <td className="text-center">
                {ready&&<button className="text-teal underline" onMouseDown={e=>e.preventDefault()}
                  onClick={()=>add(draft)}>add</button>}
              </td>
            </tr>;
          })}
        </tbody>
      </table>
      </div>

      {columns.modal}
      {menu&&<ActionMenu label="Primer actions" x={menu.x} y={menu.y} close={()=>setMenu(undefined)} actions={[
        {label:'Copy',run:async()=>{
          try {
            await navigator.clipboard.writeText(columns.visible.map(c=>cellValue(menu.row,c.key)).join('\t'));
            store.say('Row copied to clipboard');
          }catch{setError('Clipboard unavailable. Check clipboard permissions.');}
        }},
        {label:'Duplicate',run:()=>store.duplicateOligo(menu.row.id)},
        {label:'Attach to sequence…',run:()=>setAction({kind:'Attach',row:menu.row,to:store.active()?.id??store.documents[0]?.id??''})},
        {label:'Move to repository…',run:()=>setAction({kind:'Move',row:menu.row,to:destinations.find(d=>d.id!==scope)?.id??''})},
        {label:'Delete',run:()=>setAction({kind:'Delete',row:menu.row,to:''})},
      ]}/>}
      {action&&<Modal title={action.kind+' '+action.row.name} onClose={()=>setAction(undefined)}
        footer={<><button className={buttonClass} onClick={()=>setAction(undefined)}>Cancel</button>
          <button className={primaryButtonClass} disabled={action.kind!=='Delete'&&!options.some(o=>o.id===action.to&&!o.disabled)}
            onClick={apply}>{action.kind}</button></>}>
        {action.kind==='Delete'?<p>Remove this row from the library? Attached copies will stay on their sequences and will no longer be linked.</p>
          :options.length?<label>{action.kind==='Attach'?'DNA sequence':'Destination repository'}
            <select className={inputClass} value={action.to} onChange={e=>setAction({...action,to:e.target.value})}>
              {options.map(o=><option key={o.id} disabled={o.disabled} value={o.id}>{o.name}{o.disabled?' (already present)':''}</option>)}
            </select></label>
          :<p>{action.kind==='Attach'?'Open a DNA sequence first.':'Create a project or assign a primer folder first.'}</p>}
      </Modal>}
      <footer className="flex flex-wrap gap-2 px-3 py-2 text-xs opacity-65">
        <span>Primer repository</span> · <span>{oligos.length} kept</span>
        <span className="ml-auto">Drag cells to select · Drag row numbers to reorder · Right-click for actions</span>
      </footer>
    </section>
  );
}

function formatAdded(iso: string | undefined): string {
  if (iso === undefined) return '\u2014';
  const when = new Date(iso);
  return globalThis.Number.isNaN(when.getTime()) ? '\u2014' : when.toLocaleDateString(undefined, { dateStyle: 'medium' });
}

export { oligosToCsv };
