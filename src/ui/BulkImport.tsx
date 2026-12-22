import {Glyph} from './Glyph';
import {collapseAt,isPrimerAnnotation} from './annotationDisplay';
import {useEffect,useState} from 'react';
import {importFile,OPENABLE_EXTENSIONS} from '../core/formats';
import {readZip,isZip} from '../core/formats/zip';
import {newId} from '../core/sequence';
import type {Item} from '../core/types';
import {useStore} from '../state/store';
import Modal,{buttonClass,primaryButtonClass,inputClass} from './Modal';
import {FileDrop} from './FileDrop';

type Row={path:string;records:Item[];attachment:boolean};

async function convert(path:string,bytes:Uint8Array):Promise<Row>{
  const name=path.split('/').at(-1)!;
  if(OPENABLE_EXTENSIONS.some(ext=>name.toLowerCase().endsWith(ext))&&!isZip(bytes)){
    const result=await importFile(name,bytes,1);
    const records=[...result.dna,...result.proteins];
    if(records.length&&!result.problems.length)return {path,records,attachment:false};
  }
  // Keep opaque data inert. An imported HTML file must never run in the app.
  const data=await new Promise<string>((resolve,reject)=>{
    const reader=new FileReader();
    reader.onload=()=>resolve(String(reader.result).split(',')[1]??'');
    reader.onerror=()=>reject(reader.error);
    reader.readAsDataURL(new Blob([new Uint8Array(bytes)]));
  });
  const now=new Date().toISOString();
  return {path,attachment:true,records:[{id:newId('note'),name,kind:'notebook',createdAt:now,updatedAt:now,
    attachment:{name,data},links:[],blocks:[{id:newId('block'),kind:'text',text:'Imported from '+path}]}]};
}

export function BulkImport({close,initial,workspace,guide}:{close:()=>void;initial:File[];workspace:string;guide:boolean}){
  const [help,setHelp]=useState(guide);
  const [step,setStep]=useState(0);
  const store=useStore();
  const [rows,setRows]=useState<Row[]>([]);
  const [issues,setIssues]=useState<string[]>([]);
  const [root,setRoot]=useState('Project import');
  const [parent,setParent]=useState('');
  const [busy,setBusy]=useState(false);
  const siblings=new Set(store.folders.filter(f=>f.parentId===(parent||null)).map(f=>f.name.toLowerCase()));
  const duplicate=siblings.has(root.trim().toLowerCase());
  function nextFolder(){
    const base=root.trim().replace(/ \d+$/,'');
    let number=2;
    while(siblings.has((base+' '+number).toLowerCase()))number++;
    return base+' '+number;
  }
  const records=rows.flatMap(row=>row.records);
  async function load(files:File[]){
    setBusy(true);
    const next:Row[]=[],errors:string[]=[];
    try{
      let total=0;
      for(const file of files){
        if(file.size>200_000_000){errors.push('Skipped '+file.name+' over 200 MB.');continue;}
        const bytes=new Uint8Array(await file.arrayBuffer());
        const zip=isZip(bytes);
        if(!zip&&/\.zip$/i.test(file.name)){errors.push('Could not read ZIP '+file.name);continue;}
        if(zip&&files.length===1)setRoot(file.name.replace(/\.zip$/i,''));
        const group=zip?await readZip(bytes):{entries:[{name:file.webkitRelativePath||file.name,bytes}],problems:[]};
        errors.push(...group.problems);
        for(const entry of group.entries){
          const path=entry.name.replaceAll('\\','/');
          const parts=path.split('/');
          if(parts.length>80||parts.some(s=>!s.trim()||s==='.'||s==='..'||/[\x00-\x1f:]/.test(s))){
            errors.push('Skipped unsafe path '+path);continue;
          }
          total+=entry.bytes.length;
          if(total>200_000_000)throw Error('200 MB batch limit reached. Import smaller batches.');
          next.push(await convert(path,entry.bytes));
        }
      }
    }catch(e){errors.push(String(e));}
    setRows(next);setIssues(errors);setBusy(false);
  }
  useEffect(()=>{if(initial.length)void load(initial);},[initial]);
  function commit(){
    store.importTree(root.trim(),parent||null,rows);
    store.say('Imported '+records.length+(records.length===1?' record into ':' records into ')+root.trim()+'.');
    close();
  }
  function folderLabel(id:string){
    const parts:string[]=[];
    let f=store.folders.find(x=>x.id===id);
    while(f&&parts.length<=store.folders.length){
      parts.unshift(f.name);
      const parent=f.parentId;
      f=store.folders.find(x=>x.id===parent);
    }
    return parts.join(' / ');
  }
  const destination=[workspace||'Browser storage',parent&&folderLabel(parent),root.trim()].filter(Boolean).join(' / ');
  const steps=[
    ['Prepare an export',<>Export your project or folder as a ZIP. Choose GenBank for annotated sequences and HTML or PDF for notebook attachments. Keep an untouched backup of the original export.</>],
    ['Choose a location',<>For local files, set a workspace using <b>File Explorer → Set path</b> before importing. Drop the ZIP here or pick an extracted folder. Choose a destination and name the new folder. Ligate recreates subfolders containing files and omits empty folders.</>],
    ['Review the conversion',<>GenBank, SnapGene DNA, FASTA and other recognized sequences become editable <b>.ligate</b> records. One source may create multiple records. PDF, HTML, CSV and unrecognized files become downloadable attachments in <b>.ligatenote</b> entries. For editable sequences, include sequence exports. Import primer CSVs separately from the repository.</>],
    ['Import and verify',<>Review warnings and counts before choosing <b>Import</b>. Split large archives into batches of at most 1,000 ZIP entries and 200 MB expanded. Use <b>Save</b> if autosave is off. Check the folder in File Explorer and open a few records. Undo reverses the import. This is a local copy with no ongoing sync.</>],
  ] as const;
  return <Modal title="Import project files" wide onClose={close} footer={<>
    <button className={buttonClass} onClick={close}>Cancel</button>
    <button disabled={busy||!rows.length||!root.trim()||duplicate} className={primaryButtonClass} onClick={commit}>Import {records.length} {records.length===1?'record':'records'}</button>
  </>}>
    <div className="mb-3 flex items-center justify-between gap-2">
      <span role="status">{busy?'Reading files…':rows.length?rows.length+(rows.length===1?' file selected':' files selected'):'Import an exported ZIP, a folder, or individual files.'}</span>
      <button className="font-medium text-emerald-700 dark:text-teal" aria-expanded={help} onClick={()=>setHelp(!help)}>{help?'Hide help':'Help'}</button>
    </div>
    {help&&<section aria-label="Project import guide" className="mb-3 space-y-2 rounded-lg bg-teal/10 p-4 leading-relaxed">
      <div className="text-[11px] uppercase tracking-wide">Step {step+1} of {steps.length}</div>
      <h3 className="text-sm font-semibold">{steps[step]![0]}</h3>
      <p>{steps[step]![1]}</p>
      <div className="flex justify-between">
        <button className="disabled:opacity-30" disabled={!step} onClick={()=>setStep(step-1)}>Back</button>
        <button className="font-semibold" onClick={()=>step===steps.length-1?setHelp(false):setStep(step+1)}>{step===steps.length-1?'Done':'Next'}</button>
      </div>
    </section>}
    <FileDrop folders accept=".zip,.gb,.gbk,.fa,.fasta,.dna,.pdf,.html,.csv" formats="Project ZIP or individual files" compact={!!rows.length} load={load}/>
    {!busy&&rows.length>0&&<ul aria-label="Selected files" className="mb-3 max-h-48 overflow-y-auto rounded-lg border border-blue-200 bg-blue-50 dark:border-sky-800 dark:bg-sky-950">
      {rows.map((r,i)=>{
        const attached=r.records.reduce((n,item)=>n+(item.kind==='notebook'||item.kind==='protein'?0:item.primers.length),0);
        const primers=r.records.reduce((n,item)=>n+(item.kind==='notebook'?0:item.features.filter(isPrimerAnnotation).length),0);
        return <li key={i} className="flex items-center gap-3 border-b border-blue-200 px-3 py-2.5 last:border-b-0 dark:border-sky-800">
          <span className="shrink-0 text-blue-700 dark:text-sky-300"><Glyph name="file"/></span>
          <div className="min-w-0 flex-1">
            <div className="text-sm font-semibold text-blue-800 [overflow-wrap:anywhere] dark:text-sky-200">{r.path}</div>
            <div className="mt-0.5 text-xs">{r.attachment?'Attachment · .ligatenote':r.records.length+' editable · .ligate'}
              {attached>0&&' · '+attached+(attached===1?' attached primer':' attached primers')}
              {primers>=collapseAt&&' · '+primers+' primer annotations initially hidden'}</div>
          </div>
          <button type="button" aria-label={'Remove '+r.path+' from import'} title="Remove from import"
            className="grid h-7 w-7 shrink-0 place-items-center rounded text-lg text-blue-800 hover:bg-blue-200 dark:text-sky-200 dark:hover:bg-sky-800"
            onClick={()=>setRows(list=>list.filter((_,index)=>index!==i))}>×</button>
        </li>;
      })}
    </ul>}
    <label className="mb-3 block cursor-pointer text-center text-teal">Choose an extracted folder
      <input className="sr-only" type="file" multiple ref={node=>{node?.setAttribute('webkitdirectory','');}}
        onChange={e=>{if(!busy)void load(Array.from(e.target.files??[]));e.target.value='';}}/>
    </label>
    <div className="mb-3 grid grid-cols-2 gap-3">
      <label>Destination<select className={inputClass} value={parent} onChange={e=>setParent(e.target.value)}>
        <option value="">Workspace root</option>{store.folders.map(f=><option key={f.id} value={f.id}>{folderLabel(f.id)}</option>)}
      </select></label>
      <label>New folder<input aria-invalid={duplicate} aria-describedby={duplicate?'folder-conflict':undefined} className={inputClass} value={root} onChange={e=>setRoot(e.target.value)}/></label>
    </div>
    {duplicate&&<div id="folder-conflict" role="alert" className="mb-2 flex flex-wrap items-center gap-2 rounded bg-amber-100 px-3 py-2 text-amber-950">
      This folder already exists. Choose a new name to import.
      <button className="font-semibold underline" onClick={()=>setRoot(nextFolder())}>Use {nextFolder()}</button>
    </div>}
    <div className="mb-2 break-all rounded bg-current/5 px-3 py-2"><b>Import location</b> · {destination}
      {!workspace&&<p>Browser storage only. Set a workspace folder to write local files.</p>}
    </div>


    {rows.length>0&&<details className="mb-3 rounded border border-current/15 p-2 text-xs">
      <summary className="cursor-pointer font-semibold">Conversion report · {records.length} records</summary>
      <p className="my-2">Editable records retain supported fields. Source formatting and unsupported qualifiers may be lost. Attachments keep their original bytes. Unresolved primer features stay as annotations.</p>
      <ul className="max-h-40 overflow-auto">{rows.flatMap(row=>row.records.map(r=>{
        const pending=r.kind==='notebook'?[]:r.features.filter(f=>/^(primer|primer_bind)$/i.test(f.type));
        return <li key={r.id} className="border-t border-current/10 py-1"><b>{r.name}</b> · {row.attachment?'Original attachment':r.kind==='notebook'?'Entry':r.features.length+' annotations'}
          {r.kind!=='notebook'&&r.kind!=='protein'&&' · '+r.primers.length+' attached primers'}
          {!!pending.length&&<div className="text-amber-700">Unresolved · {pending.map(f=>f.name).join(', ')}</div>}
        </li>;
      }))}</ul>
    </details>}
    {!!issues.length&&<div role="alert" className="max-h-20 overflow-auto text-red-600">{issues.map((m,i)=><div key={i}>{m}</div>)}</div>}
  </Modal>;
}
