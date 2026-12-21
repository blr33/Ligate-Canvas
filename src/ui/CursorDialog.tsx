import {useLayoutEffect,useRef,useState} from 'react';
import {cleanPastedBases} from '../core/edit';
import {importFile,OPENABLE_EXTENSIONS} from '../core/formats';
import type {DnaSequence} from '../core/types';
import {useStore} from '../state/store';
import {readRecord} from './projectFiles';
import {buttonClass,inputClass,primaryButtonClass} from './Modal';

export type CursorAction={kind:'Re-index'|'Insert bases'|'Insert part';at:number;x:number;y:number};
export function CursorDialog({action,doc,close}:{action:CursorAction;doc:DnaSequence;close:()=>void}){
  const {kind,at,x,y}=action;
  const dialog=useRef<HTMLDialogElement>(null);
  const [text,setText]=useState('');
  const [location,setLocation]=useState('1');
  const [folder,setFolder]=useState<string|null>(null);
  const [files,setFiles]=useState<DnaSequence[]>([]);
  const [picked,pick]=useState<DnaSequence|null>(null);
  const [problem,setProblem]=useState('');
  const [loading,setLoading]=useState(false);
  const {documents,folders,folderOf,applyCursorEdit}=useStore();
  const current=folders.find(f=>f.id===folder);
  const shown=documents.filter(d=>d.id!==doc.id && d.molecule!=='rna' && d.seq.length && (folderOf[d.id]??null)===folder);
  const reindex=kind==='Re-index',part=kind==='Insert part';
  const next=Number(location),n=doc.seq.length;
  const {bases,rejected}=cleanPastedBases(part?picked?.seq??'':text);
  const valid=reindex ? doc.topology==='circular' && Number.isInteger(next) && next>=1 && next<=n : !!bases && !rejected && !loading;
  useLayoutEffect(()=>{
    const el=dialog.current!;
    el.showModal();
    if(kind==='Insert bases'){
      el.style.left=Math.max(8,Math.min(x-40,window.innerWidth-el.offsetWidth-8))+'px';
      el.style.top=Math.max(8,Math.min(y+18,window.innerHeight-el.offsetHeight-8))+'px';
    }
    return ()=>el.close();
  },[kind,x,y]);
  async function browse(file:File){
    setLoading(true);setProblem('');pick(null);setFiles([]);
    try{
      let candidates:DnaSequence[];
      if(/\.ligate$/i.test(file.name)){
        const item=readRecord(await file.text());
        candidates=item.kind==='notebook'||item.kind==='protein'?[]:[item];
      }else{
        const result=await importFile(file.name,new Uint8Array(await file.arrayBuffer()));
        candidates=result.dna;
      }
      const dna=candidates.filter(d=>d.molecule!=='rna' && d.seq.length);
      if(!dna.length)throw Error('No DNA sequences found in this file.');
      setFiles(dna);
      if(dna.length===1)pick(dna[0]!);
    }catch(e){setProblem(e instanceof Error?e.message:'Cannot open this file.');}
    finally{setLoading(false);}
  }
  function chooseFolder(id:string|null){setFolder(id);pick(null);setFiles([]);setProblem('');}
  const row='block w-full rounded px-2 py-2 text-left hover:bg-teal/10 aria-pressed:bg-teal/20';
  const hint='Insert '+bases.length+' base'+(bases.length===1?'':'s')+' at position '+(at+1);
  return <dialog ref={dialog} aria-label={kind} onCancel={e=>{e.preventDefault();close();}}
    className={'rounded-xl bg-white p-5 text-sm text-navy shadow-xl dark:bg-navy-700 dark:text-white '+(kind==='Insert bases'?'fixed m-0 w-[min(370px,94vw)] backdrop:bg-transparent':'m-auto w-[min(530px,94vw)] backdrop:bg-black/30')}>
    <form className="space-y-4" onSubmit={e=>{
      e.preventDefault();
      if(!valid)return;
      applyCursorEdit(doc.id,at,reindex?next:bases);
      close();
    }}>
      {reindex?<><h2 className="text-base font-semibold">Re-index sequence</h2>
        <p>Choose the new position of the base to the right of the cursor. The sequence rotates with its annotations.</p>
        <div className="grid grid-cols-2 gap-4">
          <div>Current location<div className="mt-2">{at%n+1}</div></div>
          <label>New location<input autoFocus className={inputClass} type="number" min={1} max={n} value={location} onChange={e=>setLocation(e.target.value)}/></label>
        </div>
        {doc.topology!=='circular'&&<p role="alert">Re-indexing requires a circular sequence.</p>}
      </>:part?<><h2 className="text-base font-semibold">Choose part</h2>
        <div className="flex items-center justify-between gap-2">
          <button className="truncate" type="button" disabled={!current&&!files.length} onClick={()=>chooseFolder(files.length?folder:current?.parentId??null)}>
            {files.length?'‹ Back to workspace':current?'‹ '+current.name:'Workspace'}
          </button>
          <label className={buttonClass+' cursor-pointer'}>Browse files…
            <input type="file" className="sr-only" accept={['.ligate',...OPENABLE_EXTENSIONS].join(',')} disabled={loading}
              onChange={e=>{const file=e.target.files?.[0];if(file)void browse(file);e.target.value='';}}/>
          </label>
        </div>
        <div className="h-48 overflow-auto rounded border border-current/15 p-1">
          {!files.length&&folders.filter(f=>f.parentId===folder).map(f=><button key={f.id} className={row} type="button" onClick={()=>chooseFolder(f.id)}>▸ {f.name}</button>)}
          {(files.length?files:shown).map((d,i)=><button key={i} type="button" className={row} aria-pressed={picked===d} onClick={()=>pick(d)}>
            <span className="float-right opacity-60">{d.seq.length} bp</span>{d.name}</button>)}
          {!files.length&&!shown.length&&<p className="p-2 opacity-60">No other DNA sequences here. Open a folder or browse files.</p>}
        </div>
        <p>{problem || (loading?'Reading file…':picked?hint+'. Only bases will be inserted.':'Select a DNA sequence.')}</p>
      </>:<>
        <input aria-label="Bases to insert" className={inputClass+' seq-mono'} autoFocus autoComplete="off" spellCheck={false} value={text} onChange={e=>setText(e.target.value)}/>
        <p><kbd>Enter</kbd> · {hint}</p>
        <p><kbd>Esc</kbd> · Cancel</p>
      </>}
      {rejected&&<p role="alert">Invalid letters in sequence.</p>}
      <div className="flex justify-end gap-2">
        <button type="button" className={buttonClass} onClick={close}>Cancel</button>
        <button type="submit" className={primaryButtonClass} disabled={!valid}>{kind}</button>
      </div>
    </form>
  </dialog>;
}
