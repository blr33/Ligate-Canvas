import {createPortal} from 'react-dom';
import {recover,persist} from './recovery';
import {CsvReview,type Conflict} from './CsvReview';
import {WorkspaceTools} from './WorkspaceTools';
import {restoreDocument} from './workspaceAdapter';
import {Settings} from './Settings';
import {archiveChanged,archiveLocal,rememberLocal} from './Versions';
import {useEffect,useRef,useState} from 'react';
import {trackedOf,useStore,type Tracked} from '../state/store';
import {chooseDisk,Project,readRecord} from './projectFiles';

const intervals=new Map([[500,'0.5 seconds'],[5000,'5 seconds'],[30000,'30 seconds'],[60000,'1 minute'],[300000,'5 minutes']]);
const settingsKey='ligate.autosave.v1';
function preferences(){
  try{
    const value=JSON.parse(localStorage.getItem(settingsKey)??'null');
    if(typeof value?.enabled==='boolean' && intervals.has(value.delay)){
      return {enabled:Boolean(value.enabled),delay:Number(value.delay)};
    }
  }catch{ /* Use defaults when storage is unavailable. */ }
  return {enabled:true,delay:500};
}
const recoveryKey='ligate.recovery.v1';
const setupKey='ligate.workspaceSetup.v1';
function needsSetup(){
  try{return !localStorage.getItem(setupKey)&&!localStorage.getItem(recoveryKey);}
  catch{return true;}
}
export async function restoreLocal(){
  try{
    const raw=await recover();
    if(!raw)return;
    const {data,activeId}=JSON.parse(raw) as {data:Tracked;activeId:string|null};
    const {documents,proteins,notes,folders,folderOf,oligos,alignments}=data;
    const items=[...documents,...proteins,...notes];
    if(![folders,oligos,alignments].every(Array.isArray)||!folderOf)return;
    for(const item of items)readRecord(JSON.stringify(item));
    const store=useStore.getState();
    rememberLocal(data);
    store.loadProject({documents:documents.map(restoreDocument),proteins,notes,folders,folderOf,oligos,alignments});
    if(activeId && items.some(i=>i.id===activeId))store.setActive(activeId);
    store.say('Restored local work.');
  }catch{ /* The app can still run with browser storage disabled. */ }
}
const describe=(error:unknown)=>error instanceof Error?error.message:String(error);

export function ProjectLocation({trigger,onPath}:{trigger:React.RefObject<HTMLButtonElement|null>;onPath:(path:string)=>void}){

  const [review,setReview]=useState<{conflict:Conflict;finish:(rows:Tracked['oligos']|null)=>void}>();
  const [options,setOptions]=useState(preferences);
  const [setup,setSetup]=useState(needsSetup);
  const welcome=useRef<HTMLDialogElement>(null);
  useEffect(()=>{
    if(setup)welcome.current?.showModal();
  },[setup]);
  function finishSetup(){
    try{localStorage.setItem(setupKey,'done');}catch{ /* A private session may forget the choice. */ }
    welcome.current?.close();
    setSetup(false);
  }

  const sidebarOpen=useStore(state=>state.sidebarOpen);
  const [label,setLabel]=useState('Set project folder');
  const [status,setStatus]=useState('');
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  const disk=useRef<Project|null>(null);
  const dirty=useRef(false);
  const suspended=useRef(false);
  const queue=useRef(Promise.resolve());
  const timer=useRef<number|undefined>(undefined);
  const revision=useRef(0);
  const save=useRef<()=>Promise<void>>(async()=>{});
  useEffect(()=>{
    function flush(manual:string|null=null){
      window.clearTimeout(timer.current);timer.current=undefined;
      const generation=revision.current;
      const data=trackedOf(useStore.getState());
      const project=disk.current;
      const activeId=useStore.getState().activeId;
      const savedAt=Date.now();
      queue.current=queue.current.then(async()=>{
        if(project)await project.save(data,manual);
        else {
          await persist(JSON.stringify({data,activeId,savedAt}));
          try{await archiveLocal(data,manual);}
          catch(e){if(generation===revision.current){dirty.current=false;setStatus('Saved locally');setError('Local recovery saved. Version history unavailable. '+describe(e));}return;}
        }
        archiveChanged(project);
        if(generation===revision.current){
          dirty.current=false;
          setError('');
          setStatus(project?'Saved':'Saved locally');
        }
      }).catch(e=>{setError('Save failed. '+describe(e));setStatus('Unsaved');});
      return queue.current;
    }
    save.current=flush;
    function manual(){
      if(useStore.getState().readOnly){useStore.getState().say('Read-only mode');return;}
      dirty.current=true;revision.current++;
      setStatus('Saving…');
      void flush(useStore.getState().activeId);
    }
    window.addEventListener('ligate-save',manual);
    const unsubscribe=useStore.subscribe((state,prev)=>{
      if(suspended.current)return;
      const current=trackedOf(state);
      if(!(Object.keys(current) as (keyof Tracked)[]).some(key=>current[key]!==prev[key]))return;
      // Never replace a previous recovery with the startup example.
      if(!disk.current && !prev.documents.length && !prev.notes.length && !prev.proteins.length && !state.notes.length && !state.proteins.length && !state.oligos.length && !state.alignments.length && !prev.folders.length && state.documents.length)return;

      dirty.current=true;revision.current++;
      schedule();
    });
    function schedule(){
      if(!dirty.current)return;
      setStatus('Unsaved');
      if(!options.enabled || timer.current!==undefined)return;
      timer.current=window.setTimeout(()=>{setStatus('Saving…');void flush();},options.delay);
    }
    schedule();
    function leave(e:BeforeUnloadEvent){
      if(!dirty.current)return;
      if(options.enabled && !disk.current){
        try{
          const state=useStore.getState();
          localStorage.setItem(recoveryKey,JSON.stringify({data:trackedOf(state),activeId:state.activeId,savedAt:Date.now()}));
          return;
        }catch{ /* Warn before leaving with unsaved changes. */ }
      }
      e.preventDefault();e.returnValue=true;
    }
    function hide(){if(options.enabled && document.hidden && dirty.current)void flush();}
    window.addEventListener('beforeunload',leave);
    document.addEventListener('visibilitychange',hide);
    return ()=>{window.removeEventListener('ligate-save',manual);unsubscribe();window.clearTimeout(timer.current);timer.current=undefined;window.removeEventListener('beforeunload',leave);document.removeEventListener('visibilitychange',hide);};
  },[options]);

  function configure(next:typeof options){
    setOptions(next);
    try{localStorage.setItem(settingsKey,JSON.stringify(next));}
    catch{setError('Settings apply only to this session.');}
  }
  async function choose(){
    if(busy)return;
    if(useStore.getState().readOnly){setError('Unlock the workspace before switching folders.');return;}
    setBusy(true);setError('');
    try{
      const target=await chooseDisk();
      if(!target)return;
      if(dirty.current && options.enabled)await save.current();
      const next=new Project(target);
      const contents=await next.open(conflict=>new Promise(resolve=>{
        setReview({conflict,finish:rows=>{setReview(undefined);resolve(rows);}});
      }));
      if(contents && dirty.current)throw Error('Unsaved changes. Choose a new empty folder to save a copy before opening another project.');
      const recovered=next.relocated?'Found '+next.relocated+' moved or renamed record'+(next.relocated===1?'':'s')+'. Update the index and open this workspace?':'Open this workspace and replace the current view?';
      if(contents&&!window.confirm((target.name||'Workspace')+'\n'+recovered))return;
      window.clearTimeout(timer.current);timer.current=undefined;
      suspended.current=true;
      if(contents)useStore.getState().loadProject(contents);
      disk.current=next;setOutside('');archiveChanged(next);
      const path=target.name||'Selected directory';
      setLabel(path);onPath(path);
      finishSetup();
      setStatus('Saving…');
      dirty.current=true;
      suspended.current=false;
      await save.current();
      if(!contents&&!dirty.current){
        try{await persist(null);}catch{ /* folder saved */ }
      }
    }catch(e){
      if(!(e instanceof DOMException && e.name==='AbortError'))setError(describe(e));
    }finally{suspended.current=false;setBusy(false);}
  }
  const [outside,setOutside]=useState('');
  const [branch,setBranch]=useState('');
  useEffect(()=>{
    let pending=false,live=true;
    async function check(){
      const source=disk.current;
      if(pending||!source||busy||document.hidden||dirty.current)return;
      pending=true;
      const generation=revision.current;
      try{
        const file=await source.externalChange();
        if(live&&source===disk.current&&generation===revision.current&&!dirty.current)setOutside(file??'');
        const head=await source.disk.read('.git/HEAD').catch(()=>null);
        if(live&&source===disk.current)setBranch(head?.startsWith('ref: refs/heads/')?head.slice(16).trim():'');
      }catch{if(live&&generation===revision.current)setOutside('workspace unavailable');}
      finally{pending=false;}
    }
    void check();
    window.addEventListener('focus',check);
    const poll=setInterval(check,60000);
    return ()=>{live=false;clearInterval(poll);window.removeEventListener('focus',check);};
  },[busy]);
  return <div className="ml-auto flex min-w-0 items-center gap-2 pr-3 text-xs">
    <WorkspaceTools path={label}/>
    {review&&createPortal(<CsvReview {...review}/>,document.body)}
    {branch&&<span className="truncate max-w-32" title={'Git branch · '+branch}>⑂ {branch}</span>}
    {outside&&!error&&<span role="alert" title={outside} className="text-amber-700">Conflict · Reopen folder</span>}
    {setup&&<dialog ref={welcome} aria-labelledby="setup-title" aria-describedby="setup-help"
      className="m-auto w-[min(424px,92vw)] rounded-xl border border-current/10 bg-white p-6 text-navy shadow-2xl backdrop:bg-navy/30 dark:bg-navy-700 dark:text-white"
      onCancel={e=>{e.preventDefault();if(!busy){setError('');finishSetup();}}}
      onKeyDown={e=>e.stopPropagation()}>
      <img src="/ligate-icon.svg" alt="Ligate" width="42" height="42" className="mb-4"/>
      <h2 id="setup-title" className="text-xl font-semibold tracking-tight">Where should Ligate save your work?</h2>
      <div id="setup-help" className="mt-3 space-y-3 text-[13px] leading-5">
        <p>Choose an empty folder for a new workspace, or open an existing Ligate folder. Your sequences, notes and primers stay on this computer.</p>
        <p className="opacity-70">If you skip this step, clearing app storage can erase your work. You can choose a folder later in <strong>File Explorer → Set path</strong>.</p>
      </div>
      {error&&<p role="alert" className="mt-3 break-words text-xs text-red-700 dark:text-red-300">{error}</p>}
      <div className="mt-5 flex items-center justify-end gap-3 text-[13px]">
        <button className="rounded px-2 py-2 hover:bg-current/5" disabled={busy}
          onClick={()=>{setError('');finishSetup();}}>Set up later</button>
        <button autoFocus className="rounded-md bg-navy px-4 py-2 font-medium text-white dark:bg-teal dark:text-navy"
          disabled={busy} onClick={choose}>{busy?'Opening…':'Choose folder…'}</button>
      </div>
    </dialog>}
    <button ref={trigger} hidden={sidebarOpen} className="truncate hover:underline" aria-label={sidebarOpen?undefined:'Set project folder'} title={label} disabled={busy} onClick={choose}>{label} ▾</button>
    <span role="status" className="shrink-0 opacity-70">{busy?'Opening…':status || (!options.enabled?'Autosave off':'')}</span>
    <Settings>
      <label className="flex justify-between">Autosave<input type="checkbox" checked={options.enabled}
        onChange={e=>configure({...options,enabled:e.target.checked})}/></label>
      <label className="my-4 flex justify-between">Save interval
        <select className="rounded border border-current/20 bg-inherit px-2 disabled:opacity-50" disabled={!options.enabled}
          value={options.delay} onChange={e=>configure({...options,delay:Number(e.target.value)})}>
          {[...intervals].map(([ms,label])=><option key={ms} value={ms}>{label}</option>)}
        </select></label>
      <p className="text-xs opacity-70">{options.enabled?'Save changes at this interval and when leaving the tab.':'Automatic saves and local recovery updates are off. Use Save to keep changes.'}</p>
    </Settings>
    {!setup&&error&&<div role="alert" className="fixed top-10 right-3 z-[125] max-w-md rounded bg-navy p-3 text-white shadow-lg">
      {error} <button className="underline" onClick={()=>{setError('');if(dirty.current)void save.current();}}>{dirty.current?'Retry':'Dismiss'}</button>
    </div>}
  </div>;
}
