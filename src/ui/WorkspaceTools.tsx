import {useStars} from './workspaceAdapter';
import {useEffect,useState,useRef} from 'react';
import {createPortal} from 'react-dom';
import {useStore,trackedOf,VIEWS_BY_KIND} from '../state/store';
import type {Item} from '../core/types';
import {currentProject} from './Versions';
import {chooseDisk,Project} from './projectFiles';
import {archiveWorkspace} from './Portable';
import Modal,{buttonClass,primaryButtonClass,inputClass} from './Modal';

const areas=['Files','Details','Health','Trash','Backups','Display'] as const;
type Area=typeof areas[number];
type Preferences={recent:string[];favorites:string[];hidden:string[]};
const defaults:Preferences={recent:[],favorites:[],hidden:[]};
function read<T>(key:string,fallback:T):T{
  try{return JSON.parse(localStorage.getItem(key)??'null')??fallback;}catch{return fallback;}
}
function write(key:string,value:unknown){
  try{localStorage.setItem(key,JSON.stringify(value));}catch{useStore.getState().say('Preferences available for this session only.');}
}

function useSession(scope:string){
  const key='ligate.session.'+scope;
  useEffect(()=>{
    const state=useStore.getState();
    const items=state.items();
    const last=read<Partial<typeof state>>(key,{});
    const item=items.find(i=>i.id===last.activeId);
    if(item && Array.isArray(last.closedTabs)){
      const views:readonly typeof state.view[]=VIEWS_BY_KIND[item.kind??'dna'];
      const zoom=(v?:number)=>v&&Number.isFinite(v)&&v>0?v:1;
      useStore.setState({activeId:item.id,closedTabs:last.closedTabs.filter(id=>id!==item.id&&items.some(i=>i.id===id)),
        zoom:zoom(last.zoom),sequenceZoom:zoom(last.sequenceZoom),linearZoom:zoom(last.linearZoom),
        rotation:Number.isFinite(last.rotation)?last.rotation!:0,
        view:last.view&&views.includes(last.view)?last.view:views[0]!,selection:null,cursor:null});
    }
    function persist(){
      const {activeId,closedTabs,zoom,rotation,sequenceZoom,linearZoom,view}=useStore.getState();
      if(activeId)write(key,{activeId,closedTabs,zoom,rotation,sequenceZoom,linearZoom,view});
    }
    const stop=useStore.subscribe((s,p)=>{
      if(s.activeId!==p.activeId||s.closedTabs!==p.closedTabs||s.view!==p.view||
        s.zoom!==p.zoom||s.rotation!==p.rotation||s.linearZoom!==p.linearZoom||s.sequenceZoom!==p.sequenceZoom){
        if(s.folders===p.folders)persist();
      }
    });
    window.addEventListener('pagehide',persist);
    return ()=>{stop();window.removeEventListener('pagehide',persist);};
  },[key]);
  const id=useStore(s=>s.activeId),view=useStore(s=>s.view);
  useEffect(()=>{
    if(!id)return;
    const name=key+'.scroll.'+id+'.'+view;
    const el=document.querySelector<HTMLElement>('main [data-scroll-view],main .seq-mono.overflow-auto');
    if(!el)return;
    const position=read<number>(name,0);
    const frame=requestAnimationFrame(()=>{if(position>0)el.scrollTop=position;});
    const remember=()=>write(name,el.scrollTop);
    el.addEventListener('scroll',remember);
    return ()=>{cancelAnimationFrame(frame);el.removeEventListener('scroll',remember);};
  },[key,id,view]);
}

export function Crumbs(){
  const s=useStore();
  const item=s.activeItem();
  if(!item)return null;
  const chain:typeof s.folders=[];
  let id:string|null=s.folderOf[item.id]??null;
  while(id && chain.length<s.folders.length){
    const folder=s.folders.find(f=>f.id===id);
    if(!folder)break;
    chain.unshift(folder);id=folder.parentId;
  }
  return <span className="truncate text-xs">{[{id:null,name:'Workspace'},...chain].map((f,i)=>
    <span key={f.id??'root'}><button className="crumb-link opacity-70 hover:underline" onClick={()=>{
      s.selectFolder(f.id);
      useStore.setState({sidebarOpen:true,collapsed:s.collapsed.filter(k=>!chain.slice(0,i).some(d=>d.id===k))});
      requestAnimationFrame(()=>document.querySelector<HTMLElement>('[data-folder-id="'+CSS.escape(f.id??'')+'"]')?.scrollIntoView({block:'nearest'}));
    }} aria-label={'Go to '+f.name}>{f.name}　/　</button></span>)}<strong>{item.name}</strong></span>;
}

function Fields({item}:{item:Item}){
  const s=useStore();
  const [values,set]=useState<[string,string][]>(Object.entries(item.customFields??{}));
  const [saved,applied]=useState(false);
  const names=values.map(([k])=>k.trim());
  const valid=names.every(Boolean)&&new Set(names).size===names.length;
  return <div className="space-y-3" onInput={()=>applied(false)}><h3 className="font-semibold">{item.name}</h3>
    {values.map(([key,text],i)=><div className="flex gap-2" key={i}>
      <input className={inputClass} aria-label="Field name" placeholder="Field name" value={key}
        onChange={e=>set(values.map((r,j)=>i===j?[e.target.value,text]:r))}/>
      <input className={inputClass} aria-label="Field value" placeholder="Value" value={text}
        onChange={e=>set(values.map((r,j)=>i===j?[key,e.target.value]:r))}/>
      <button aria-label="Remove field" onClick={()=>set(values.filter((_,j)=>i!==j))}>×</button>
    </div>)}
    <button className={buttonClass} onClick={()=>set([...values,['','']])}>Add field</button>{' '}
    {saved&&<span role="status">Fields updated · </span>}<button className={primaryButtonClass} disabled={s.readOnly||!valid} onClick={()=>{
      s.patchRecord(item.id,Object.fromEntries(values.map(([k,v])=>[k.trim(),v])));applied(true);
    }}>Apply fields</button>
    {!valid&&<p>Give each field a unique name.</p>}
    <h4 className="border-t border-current/15 pt-3">Linked notebook entries</h4>
    {s.notes.filter(n=>n.links.includes(item.id)).map(n=><button className="block underline" key={n.id} onClick={()=>s.setActive(n.id)}>{n.name}</button>)}
    {!s.notes.some(n=>n.links.includes(item.id))&&<p className="opacity-60">No links yet</p>}
  </div>;
}

async function inspect(){
  const s=useStore.getState(),items=s.items(),ids=new Set(items.map(i=>i.id));
  const problems:string[]=[];
  const groups=new Map<string,string[]>();
  for(const item of items){
    if(item.kind==='notebook'){
      for(const id of item.links)if(!ids.has(id))problems.push(item.name+' · missing link '+id);
    }else if(item.seq){
      const key=(item.kind??'dna')+':'+item.seq.toUpperCase();
      groups.set(key,[...groups.get(key)??[],item.name]);
    }
    const folder=s.folderOf[item.id];
    if(folder&&!s.folders.some(f=>f.id===folder))problems.push(item.name+' · missing folder');
  }
  for(const names of groups.values())if(names.length>1)problems.push('Identical sequence · '+names.join(', '));
  const p=currentProject();
  if(p){
    const change=await p.externalChange(true);
    if(change)problems.push('Missing or modified file · '+change);
    const seen=new Set<string>();
    for(const v of p.versions)if(!seen.has(v.token)){
      seen.add(v.token);
      if(await p.readVersion(v)===null)problems.push('Missing version · '+v.name+' · '+v.at);
    }
  }
  return problems.length?problems:['No issues found in '+items.length+' records.'];
}

export function WorkspaceTools({path}:{path:string}){
  const s=useStore(),item=s.activeItem();
  const [area,show]=useState<Area|null>(null);
  const [focus,setFocus]=useState(false);
  const [report,reportTo]=useState<string[]>([]);
  const [query,search]=useState('');
  const [filter,choose]=useState('Recent');
  const [backup,target]=useState<Project>();
  const [message,notify]=useState('');
  const [interval,frequency]=useState(0);
  const saving=useRef(false);
  const source=useRef<Project|null>(null);
  const key='ligate.workspace.preferences.'+path;
  useSession(path);
  const [prefs,setPrefs]=useState(defaults);
  const {stars,update:star}=useStars();
  const favorites=stars??prefs.favorites;
  function change(p:Preferences){
    setPrefs(p);
    write(key,p);
    if(p.favorites!==prefs.favorites)star?.(p.favorites);
  }
  useEffect(()=>{
    const current=read(key,defaults);
    const update=(p:Preferences)=>{setPrefs(p);write(key,p);};
    update(s.activeId?{...current,recent:[s.activeId,...current.recent.filter(id=>id!==s.activeId)].slice(0,50)}:current);
  },[key,s.activeId]);
  useEffect(()=>{target(undefined);frequency(0);notify('');},[path]);
  useEffect(()=>{
    document.body.classList.toggle('workspace-focus',focus);
    for(const option of ['commands','create','views'])document.body.classList.toggle('hide-'+option,prefs.hidden.includes(option));
    function esc(e:KeyboardEvent){if(e.key==='Escape'&&!area)setFocus(false);}
    window.addEventListener('keydown',esc);return ()=>window.removeEventListener('keydown',esc);
  },[focus,prefs,area]);
  async function run(p:Project){
    if(saving.current || source.current!==currentProject())return;
    saving.current=true;
    try{
      await p.save(trackedOf(useStore.getState()));
      notify('Backup saved · '+new Date().toLocaleString());
    }catch(e){notify('Backup failed · '+String(e));frequency(0);}
    finally{saving.current=false;}
  }
  useEffect(()=>{
    if(!backup||!interval)return;
    const timer=setInterval(()=>void run(backup),interval*60000);
    return ()=>clearInterval(timer);
  },[backup,interval]);
  async function select(){
    try{
      const original=currentProject();
      const disk=await chooseDisk();
      if(!disk)return;
      if(disk.name===currentProject()?.disk.name||await new Project(disk).open()!==null)
        throw Error('Choose a separate empty backup folder.');
      const copy=new Project(disk);
      if(original!==currentProject())return;
      source.current=original;target(copy);await run(copy);
    }catch(e){notify(String(e));}
  }
  const all=area?s.items():[];
  const shown=all.filter(i=>area==='Trash'?!!i.trashed:!i.trashed&&
    (filter==='All'||(filter==='Favorites'?favorites:prefs.recent).includes(i.id))&&
    i.name.toLowerCase().includes(query.toLowerCase()));
  if(filter==='Recent')shown.sort((a,b)=>prefs.recent.indexOf(a.id)-prefs.recent.indexOf(b.id));
  const keys=[...new Set(shown.flatMap(i=>Object.keys(i.customFields??{})))];
  function check(){reportTo(['Checking…']);void inspect().then(reportTo,e=>reportTo([String(e)]));}
  return <>
    {focus&&<button onClick={()=>setFocus(false)}>Exit focus</button>}
    <button className="shrink-0 px-1 hover:underline" aria-label="Workspace tools" title="Workspace tools" onClick={()=>show('Files')}>
      {s.readOnly?'Read-only':message.startsWith('Backup failed')?'Backup failed':'Workspace'} ▾
    </button>
    {area&&createPortal(<Modal wide title="Workspace" onClose={()=>show(null)} footer={<>
      <label className="mr-auto"><input type="checkbox" checked={s.readOnly} onChange={e=>useStore.setState({readOnly:e.target.checked})}/> Read-only mode</label>
      <button className={buttonClass} onClick={()=>show(null)}>Done</button>
    </>}>
      <nav className="mb-4 flex flex-wrap gap-4 border-b border-current/10">{areas.map(a=>
        <button key={a} className={'pb-2 '+(a===area?'border-b-2 border-teal font-semibold':'opacity-70')}
          onClick={()=>{show(a);if(a==='Health')check();}}>{a}</button>)}</nav>
      {area==='Details'&&(item?<Fields item={item} key={item.id}/>:'Open a file first.')}
      {area==='Health'&&<><button className={buttonClass} onClick={check}>Check again</button>
        {report.map((r,i)=><p key={i} className="my-2 break-all">{r}</p>)}</>}
      {(area==='Files'||area==='Trash')&&<>
        {area==='Files'&&<div className="mb-3 flex gap-3">
          <select aria-label="File list" value={filter} onChange={e=>choose(e.target.value)}>
            <option>Recent</option><option>Favorites</option><option>All</option></select>
          <input type="search" placeholder="Filter filenames" className={inputClass} value={query} onChange={e=>search(e.target.value)}/>
        </div>}
        <div className="max-h-80 overflow-auto"><table className="w-full text-left"><thead><tr><th>File</th>{keys.map(k=><th key={k}>{k}</th>)}<th/></tr></thead>
          <tbody>{shown.map(i=>{
            const starred=favorites.includes(i.id);
            return <tr key={i.id} className="border-t border-current/10">
              <td className="py-2 pr-3"><button aria-label={(starred?'Unfavorite ':'Favorite ')+i.name} onClick={()=>
                change({...prefs,favorites:starred?favorites.filter(id=>id!==i.id):[...favorites,i.id]})}>{starred?'★':'☆'}</button>{' '}
                <button onClick={()=>{s.setActive(i.id);show(null);}}>{i.name}</button>
                <small className="block opacity-60">{currentProject()?.pathFor(i.id)}</small></td>
              {keys.map(k=><td className="px-2" key={k}>{Object.hasOwn(i.customFields??{},k)?i.customFields?.[k]:''}</td>)}
              <td className="whitespace-nowrap text-right"><button onClick={()=>{s.setActive(i.id);show('Details');}}>Details</button> · <button disabled={s.readOnly}
                onClick={()=>s.patchRecord(i.id,i.customFields??{},!i.trashed)}>{i.trashed?'Restore':'Move to Trash'}</button></td>
            </tr>;
          })}</tbody></table>{!shown.length&&<p className="py-4 opacity-60">No files here.</p>}</div>
      </>}
      {area==='Backups'&&<div className="space-y-3">
        <p>{path} · Save a separate workspace with its own version history. Choose an empty folder outside the workspace. Scheduling runs while this workspace is open.</p>
        <button className={buttonClass} onClick={()=>void select()}>Choose backup folder</button>
        {backup&&<div className="flex flex-wrap gap-3">{backup.disk.name}
          <select aria-label="Backup schedule" value={interval} onChange={e=>frequency(Number(e.target.value))}>
            <option value={0}>Manual only</option>{[5,15,60].map(n=><option key={n} value={n}>Every {n} minutes</option>)}</select>
          <button className="underline" onClick={()=>void run(backup)}>Back up now</button></div>}
        <p role="status">{message}</p>
        <button className={buttonClass} onClick={()=>void archiveWorkspace()}>Export workspace ZIP</button>
      </div>}
      {area==='Display'&&<div className="space-y-3">
        <button className={buttonClass} onClick={()=>{setFocus(!focus);show(null);}}>{focus?'Exit':'Enter'} focus mode</button>
        <h3>Show in toolbar</h3>
        {(['commands','create','views'] as const).map((k,i)=><label key={k} className="block">
          <input type="checkbox" checked={!prefs.hidden.includes(k)} onChange={e=>
            change({...prefs,hidden:e.target.checked?prefs.hidden.filter(x=>x!==k):[...prefs.hidden,k]})}/> {['Command search','Create menu','View tabs'][i]}
        </label>)}
      </div>}
    </Modal>,document.body)}
  </>;
}
