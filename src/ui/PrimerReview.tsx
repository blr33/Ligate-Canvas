import { useMemo, useState } from 'react';
import type { DnaSequence, NotebookEntry, Primer } from '../core/types';
import { oligosToPrimers, parseOligoTable } from '../core/oligos';
import { findBindings } from '../core/primers';
import { normalizeSeq, reverseComplement } from '../core/sequence';
import Modal, { buttonClass, inputClass, primaryButtonClass } from './Modal';
import { compareText } from './compareText';

type Limits = { errors: number; gaps: number };

let sessionLimits: Limits = {errors:0,gaps:0};
function useLimits() {
  const [value,set] = useState(sessionLimits);
  return [value,(next:Limits)=>{ sessionLimits=next; set(next); }] as const;
}

function LimitsEditor({ value, change }: { value: Limits; change: (v: Limits) => void }) {
  return <div className="my-2 flex flex-wrap items-center gap-3">
    {(['errors','gaps'] as const).map(key => <label key={key}>
      {key === 'errors' ? 'Max mismatches' : 'Max gap bases'}
      <input type="number" min={0} max={8} value={value[key]} className="ml-2 w-14 rounded border border-current/20 px-1 py-1"
        onChange={e => change({...value, [key]: Math.max(0,Math.min(8, Math.floor(Number(e.target.value))))})}/>
    </label>)}
    <span className="opacity-65">Full length · best matches on both strands</span>
  </div>;
}

export function AlignmentPreview({doc, primer, limits}: { doc: DnaSequence; primer: Primer; limits: Limits }) {
  const seq = normalizeSeq(primer.sequence);
  const result = useMemo(() => {
    if (!seq || !doc.seq || seq.length > doc.seq.length + limits.gaps) return [];
    return [seq, reverseComplement(seq)].flatMap((query,i) =>
      compareText(doc.seq, query, limits.errors, limits.gaps, doc.topology === 'circular')
        .map(hit => ({ ...hit, strand: i ? 'Reverse' : 'Forward' })));
  }, [doc.seq,doc.topology,seq,limits]);
  if (!seq) return null;
  if (!result.length) return <span className="opacity-65">No full match within limits</span>;
  return <div className="space-y-1">{result.map(hit =>
    <details key={hit.strand}>
      <summary className="cursor-pointer">{hit.strand} · {hit.start+1}–{hit.end} · {hit.errors} {hit.errors===1?'mismatch':'mismatches'} · {hit.gaps} {hit.gaps===1?'gap':'gaps'}{hit.count>1 ? ' · '+hit.count+' tied sites' : ''}</summary>
      <pre className="overflow-auto rounded bg-current/5 p-2 text-xs">{'File    '+hit.reference+'\n        '+hit.marks+'\nPrimer  '+hit.query}</pre>
    </details>)}</div>;
}

export function DraftPreview({doc, sequence}: { doc: DnaSequence; sequence: string }) {
  const [limits, set] = useLimits();
  const primer = useMemo(()=>({id:'draft', name:'Draft', sequence}),[sequence]);
  const sites = useMemo(()=> sequence.length <= doc.seq.length && sequence.length < 1000
    ? findBindings(doc,[primer]) : [],[doc,primer,sequence]);
  return <div className="mt-2">
    <LimitsEditor value={limits} change={set}/>
    <AlignmentPreview doc={doc} primer={primer} limits={limits}/>
    <p className="mt-1 opacity-65">Automatic search uses an exact 3′ match of at least 14 bases.
      {sites.length > 0 && ' Map sites: '+sites.slice(0,5).map(b=>(b.start+1)+(b.strand===1?' →':' ←')+' ('+b.mismatches+' mismatches)').join(', ')}
    </p>
  </div>;
}

export function AttachDialog({ repositorySelector,doc, documents, saved, notes, close, attach }: {
  repositorySelector: React.ReactNode; doc: DnaSequence; documents: DnaSequence[]; saved: Primer[]; notes: NotebookEntry[]; close: ()=>void; attach: (rows: Primer[])=>void;
}) {
  const [source, setSource] = useState('all');
  const [text,setText] = useState('');
  const [query,setQuery] = useState('');
  const [limits,setLimits] = useLimits();
  const [picked,setPicked] = useState<string[]>([]);
  const sheets = useMemo(()=> notes.flatMap(n=>n.blocks.flatMap(b=>b.kind==='table' ? [{
    label:n.name+' / '+b.caption, text:[b.header,...b.rows].map(row=>row.join('\t')).join('\n'),
  }] : [])),[notes]);
  const [filename,setFilename]=useState('');
  const [offset,setOffset]=useState(0);
  const table = useMemo(()=>{
    const cells=new Map<string,{number:number;raw:string;extra:[string,string][]}>();
    const parsed=parseOligoTable(text,row=>{if(!cells.has(row.sequence))cells.set(row.sequence,row);});
    return {...parsed,cells};
  },[text]);
  const existing = useMemo(()=>new Set(doc.primers.map(p=>p.sequence)),[doc]);
  const rows = useMemo(()=>{
    const list = source==='repository'?saved:source==='all' ? [...saved,...doc.primers,...documents.flatMap(d=>d.primers)] : oligosToPrimers(table.rows);
    const known = new Map(saved.map(p=>[p.sequence,p]));
    const unique = new Map<string,Primer>();
    for(const row of list) if(row.sequence && !unique.has(row.sequence))
      unique.set(row.sequence,known.get(row.sequence) ?? {...row,site:undefined});
    return [...unique.values()];
  },[source,saved,doc,documents,table]);
  const grid=useMemo(()=>{
    const origins=new Map<string,string[]>();
    for(const d of documents)for(const p of d.primers){
      const list=origins.get(p.sequence)??[];
      list.push(d.name);origins.set(p.sequence,list);
    }
    const stored=new Set(saved.map(p=>p.sequence));
    return rows.map((p,index)=>{
      const cell=table.cells.get(p.sequence);
      const extra=cell?.extra??[['Source',[stored.has(p.sequence)?'Repository':'',...(origins.get(p.sequence)??[])].filter(Boolean).join(', ')],['Notes',p.notes??'']];
      return {p,number:cell?.number??index+2,raw:cell?.raw??p.sequence,extra};
    });
  },[rows,table,documents,saved]);
  const shown=grid.filter(({p,extra})=>[p.name,p.sequence,...extra.map(x=>x[1])].join(' ').toLowerCase().includes(query.toLowerCase()));
  const headers=['Name','Sequence (5′ → 3′)',...(grid[0]?.extra.map(x=>x[0])??[]),'Review'];
  const pageSize=50;
  const location=source==='repository'?'Selected repository':source==='all'?'Selected repository and workspace sequences':
    source==='file'?(filename?'Local file / '+filename:'Clipboard / Pasted sheet'):
    'Notebook / '+sheets[Number(source)]?.label;
  function column(n:number):string {
    return (n>=26?column(Math.floor(n/26)-1):'')+String.fromCharCode(65+n%26);
  }
  const chosen = rows.filter(p=>picked.includes(p.sequence));
  function load(key:string, content:string, fileName='') {
    setOffset(0);setFilename(fileName);
    setSource(key); setText(content); setPicked([]); setQuery('');
  }
  return <Modal wide title="Attach primers" onClose={close} footer={<>
    <button className={buttonClass} onClick={close}>Cancel</button>
    <button disabled={!chosen.length} className={primaryButtonClass} onClick={()=>{attach(chosen);close();}}>Attach selected ({chosen.length})</button>
  </>}>
    <div className="mb-3">{repositorySelector}</div>
    <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
      <div><span className="mr-2 opacity-60">From</span><strong>{location}</strong></div>
      <div><span className="mr-2 opacity-60">Attach to</span><strong>{doc.name}</strong></div>
    </div>
    <div className="flex flex-wrap gap-2">
      <select className={buttonClass} aria-label="Primer source" value={source}
        onChange={e=>load(e.target.value,sheets[Number(e.target.value)]?.text ?? '')}>
        <option value="all">Selected repository and attached primers</option>
        <option value="repository">Selected repository only</option>
        <option value="file">Paste or open sheet</option>
        {sheets.map((s,i)=><option key={i} value={i}>{s.label}</option>)}
      </select>
      <label className={buttonClass}>Open CSV or TSV<input className="sr-only" type="file" accept=".csv,.tsv,.txt"
        onChange={async e=>{const file=e.target.files?.[0]; e.target.value=''; if(file)load('file',await file.text(),file.name);}}/></label>
      <input type="search" aria-label="Filter primers" placeholder="Filter all columns" className="min-w-0 flex-1 rounded border border-current/20 px-2"
        value={query} onChange={e=>{setOffset(0);setQuery(e.target.value);}}/>
    </div>
    {source==='file' && <textarea aria-label="Paste primer sheet" className={inputClass+' mt-2'} rows={1} placeholder="Paste rows from Google Sheets or Excel, including Name and Sequence" value={filename?'':text} onChange={e=>load('file',e.target.value)}/>}
    {source!=='all' && text && table.problems.length>0 && <p role="alert">{table.problems.join(' ')}</p>}
    <LimitsEditor value={limits} change={setLimits}/>
    <div className="mb-2 flex items-center justify-between gap-2 text-[11px]">
      <span>{shown.length} unique sequences · {source==='all'?'Checked rows are already attached or selected.':'Extra columns are for review only. Saved sequences reuse their repository names.'}</span>
      {shown.length>pageSize && <span className="flex shrink-0 gap-2">
        <button disabled={!offset} className="disabled:opacity-30" onClick={()=>setOffset(offset-pageSize)}>Previous</button>
        {offset+1}–{Math.min(shown.length,offset+pageSize)}
        <button className="disabled:opacity-30" disabled={offset+pageSize>=shown.length} onClick={()=>setOffset(offset+pageSize)}>Next</button>
      </span>}
    </div>
    <div className="max-h-[34vh] overflow-auto rounded border border-current/15">
      <table aria-label="Primer sheet" className="w-full border-separate border-spacing-0 whitespace-nowrap text-left text-xs [&_td]:border-r [&_td]:border-b [&_td]:border-current/10 [&_td]:px-2 [&_td]:py-1.5 [&_th]:border-r [&_th]:border-b [&_th]:border-current/15 [&_th]:px-2 [&_th]:py-1">
        <thead className="sticky top-0 z-20 bg-slate-100 dark:bg-slate-800">
          <tr className="text-center text-[11px] text-slate-500 dark:text-slate-300">
            <th className="sticky left-0 bg-slate-100 dark:bg-slate-800"/>
            {headers.map((_,i)=><th key={i} className={i===0?'sticky left-10 bg-slate-100 dark:bg-slate-800':''}>{column(i)}</th>)}
          </tr>
          <tr className="bg-white dark:bg-navy-700">
            <th className="sticky left-0 min-w-10 bg-slate-100 text-center dark:bg-slate-800">1</th>
            {headers.map((h,i)=><th key={i} className={i===0?'sticky left-10 bg-white dark:bg-navy-700':''}>{h}</th>)}
          </tr>
        </thead>
        <tbody>{shown.slice(offset,offset+pageSize).map(({p,raw,number,extra})=>{
          const attached=existing.has(p.sequence), selected=picked.includes(p.sequence);
          const bg=selected?'bg-sky-100 dark:bg-sky-950':'bg-white dark:bg-navy-700';
          return <tr key={p.sequence} className={bg}>
            <th className="sticky left-0 bg-slate-100 text-center font-normal tabular-nums dark:bg-slate-800">{number}</th>
            <td className={'sticky left-10 '+bg}><label className="flex cursor-pointer items-center gap-2">
              <input type="checkbox" aria-label={'Attach '+p.name} disabled={attached}
                checked={attached||selected} className="accent-teal"
                onChange={e=>setPicked(e.target.checked?[...picked,p.sequence]:picked.filter(seq=>seq!==p.sequence))}/>
              {p.name}{attached && <span className="text-[10px] opacity-60">Attached</span>}
            </label></td>
            <td className="seq-mono min-w-56"><div className="max-w-[32rem] break-all whitespace-normal">{raw}</div></td>
            {extra.map((pair,i)=><td key={i}>{pair[1]}</td>)}
            <td><AlignmentPreview doc={doc} primer={p} limits={limits}/></td>
          </tr>;
        })}</tbody>
      </table>
      {!shown.length && <p className="p-4 text-center opacity-60">{query?'No matching rows.':'No primers to display.'}</p>}
    </div>
    <p className="mt-2 text-[11px] opacity-65">Selected rows are saved in the project repository. The original sheet stays unchanged.</p>
  </Modal>;
}
