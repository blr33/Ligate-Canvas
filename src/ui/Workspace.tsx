import {useEffect,useState} from 'react';
import {create} from 'zustand';
import {useStore} from '../state/store';
import {isNotebook,isDna,type Item} from '../core/types';
import {parentsOf,relationTo} from '../core/lineage';
import Modal from './Modal';
import {Glyph} from './Glyph';

type Layout={compact:boolean;mini:boolean;stacked:boolean;ratio:number;featuresFirst:boolean;rowGap:number;mapStyle:string;collapseTools:boolean};
const defaults:Layout={compact:false,mini:true,stacked:false,ratio:39,featuresFirst:false,rowGap:18,mapStyle:'Canvas',collapseTools:false};
type Library={favorites:string[];tags:Record<string,string>;recent:string[];marks:Record<string,number[]>};
type Session={scope:string;peek?:string;side?:string;preview?:string;links?:string;selected:string[];filter:string;layout:Layout;library:Library};
function read<T>(key:string,fallback:T):T {
  try{return {...fallback,...JSON.parse(localStorage.getItem('canvas.'+key)??'{}')};}catch{return fallback;}
}
export const workspace=create<Session>(()=>({
  scope:'',selected:[],filter:'',layout:read('layout',defaults),
  library:read('library',{favorites:[],tags:{},recent:[],marks:{}}),
}));
workspace.subscribe((s,last)=>{
  for(const key of ['layout','library'] as const)if(s[key]!==last[key]){
    try{localStorage.setItem('canvas.'+key+(key==='library'?s.scope:''),JSON.stringify(s[key]));}catch{useStore.getState().say('Preference saved for this session only');}
  }
});
export function layout(patch:Partial<Layout>){
  workspace.setState(s=>({layout:{...s.layout,...patch}}));
}
function library(patch:Partial<Library>){
  workspace.setState(s=>({library:{...s.library,...patch}}));
}
export function mark(id:string,pos:number){
  const {marks}=workspace.getState().library;
  const list=marks[id]??[];
  library({marks:{...marks,[id]:list.includes(pos)?list.filter(p=>p!==pos):[...list,pos].sort((a,b)=>a-b)}});
}
function links(item:Item){return isNotebook(item)?item.links:parentsOf(item);}
export function useExplorer(path:string){
  const store=useStore();
  const {library:s,filter,selected}=workspace();
  useEffect(()=>{
    const scope=path?':'+path:'';
    workspace.setState({scope,library:read('library'+scope,{favorites:[],tags:{},recent:[],marks:{}}),
      preview:undefined,side:undefined,selected:[],filter:'',peek:undefined,links:undefined});
  },[path]);
  useEffect(()=>{
    const id=store.activeId;
    if(id)library({recent:[id,...workspace.getState().library.recent.filter(k=>k!==id)].slice(0,40)});
  },[store.activeId,path]);
  const items=store.items();
  const ids=new Set(items.map(i=>i.id));
  const visible=items.filter(i=>{
    if(!filter)return true;
    if(filter==='Favorites')return s.favorites.includes(i.id);
    if(filter==='Recent')return s.recent.includes(i.id);
    if(filter==='Broken links')return links(i).some(k=>!ids.has(k));
    if(filter==='This week')return isNotebook(i)&&Date.now()-Date.parse(i.updatedAt)<604800000;
    if(filter==='Undescribed')return !isNotebook(i)&&!i.description?.trim();
    if(filter==='Bookmarks')return !!s.marks[i.id]?.length;
    return s.tags[i.id]===filter.slice(4);
  });
  const open=(id:string)=>{
    const old=workspace.getState().preview;
    if(old && old!==id && !store.closedTabs.includes(old))store.closeItem(old);
    workspace.setState({preview:store.closedTabs.includes(id)||old===id?id:undefined,selected:[]});
    store.setActive(id);
  };
  function actions(i:Item){
    const favorite=s.favorites.includes(i.id);
    return [
      {label:'Quick Look',run:()=>workspace.setState({peek:i.id})},
      {label:'Open beside',run:()=>workspace.setState({side:i.id})},
      {label:'Lineage & links',run:()=>workspace.setState({links:i.id})},
      {label:favorite?'Remove favorite':'Add favorite',run:()=>library({favorites:favorite?s.favorites.filter(id=>id!==i.id):[...s.favorites,i.id]})},
      {label:'Tag…',run:()=>workspace.setState({selected:[i.id],peek:undefined,filter:filter})},
    ];
  }
  function activate(e:React.MouseEvent<HTMLElement>){
    const row=(e.target as HTMLElement).closest<HTMLElement>('[data-file-id]');
    const id=row?.dataset.fileId;
    if(!id || !row)return;
    if(e.detail>=2)workspace.setState({preview:undefined});
    if(!e.shiftKey&&!e.ctrlKey&&!e.metaKey)return;
    e.preventDefault();e.stopPropagation();
    const order=Array.from(e.currentTarget.querySelectorAll<HTMLElement>('[data-file-id]'),r=>r.dataset.fileId!);
    const a=order.indexOf(selected[0]??store.activeId??id),b=order.indexOf(id);
    workspace.setState({selected:e.shiftKey&&a>=0?order.slice(Math.min(a,b),Math.max(a,b)+1)
      :selected.includes(id)?selected.filter(k=>k!==id):[...(!selected.length&&store.activeId&&store.activeId!==id?[store.activeId]:selected),id]});
  }
  function move(id:string,to:string|null,copy=false){
    const batch=selected.includes(id)?selected:[id];
    for(const key of batch){
      if(copy)store.copyItem(key,undefined,to);
      else store.moveItem(key,to);
    }
    workspace.setState({selected:[]});
  }
  return {visible,open,actions,activate,move};
}

export function SmartFolders(){
  const {filter,library:s,selected}=workspace();
  const store=useStore();
  const [tag,setTag]=useState('');
  const choices=['Favorites','Recent','This week','Undescribed','Broken links','Bookmarks'];
  const tags=new Set(store.items().map(i=>s.tags[i.id]).filter(Boolean));
  return <div className="smart-folders">
    <select aria-label="Smart folders" value={filter} onChange={e=>workspace.setState({filter:e.target.value,selected:[]})}>
      <option value="">All files</option>
      {choices.map(c=><option key={c}>{c}</option>)}
      {[...tags].map(t=><option key={t} value={'tag:'+t}>● {t}</option>)}
    </select>
    {!!selected.length&&<div className="grid gap-2 p-1">
      <div>{selected.length} selected <button className="float-right" onClick={()=>workspace.setState({selected:[]})}>Clear</button></div>
      <form className="flex gap-1" onSubmit={e=>{
        e.preventDefault();
        const tags={...s.tags};
        for(const id of selected)tags[id]=tag.trim();
        library({tags});setTag('');workspace.setState({selected:[],filter:''});
      }}>
        <input aria-label="Tag selected files" placeholder="Tag name" className="min-w-0 flex-1" value={tag} onChange={e=>setTag(e.target.value)}/>
        <button>{tag.trim()?'Apply':'Untag'}</button>
      </form>
      <div className="flex justify-between">
        <button onClick={()=>library({favorites:[...new Set([...s.favorites,...selected])]})}>☆ Favorite</button>
        <button onClick={()=>{selected.forEach(id=>store.setActive(id));workspace.setState({selected:[],preview:undefined});}}>Open tabs</button>
      </div>
    </div>}
  </div>;
}

export function Preview({item}:{item:Item}){
  if(isNotebook(item))return <article className="preview-note">
    {item.blocks.map(b=>b.kind==='date'?<h4 key={b.id}>{b.date}</h4>:b.kind==='text'?<p key={b.id}>{b.text}</p>:
      b.kind==='image'?<figure key={b.id}><img src={b.src} alt={b.caption}/><figcaption>{b.caption}</figcaption></figure>:
      <table key={b.id}><caption>{b.caption}</caption><tbody>{[b.header,...b.rows].map((r,i)=><tr key={i}>{r.map((cell,k)=><td key={k}>{cell}</td>)}</tr>)}</tbody></table>)}
  </article>;
  return <div className="preview-note">
    <h4>{item.seq.length.toLocaleString()} {isDna(item)?'bp · '+item.topology:'residues'} · {item.features.length} features</h4>
    {item.description&&<p>{item.description}</p>}
    {item.features.slice(0,100).map(f=><div key={f.id} className="flex gap-3 border-b border-current/10 py-1">
      <span className="truncate">{f.name}</span><small className="ml-auto">{f.start+1}–{f.end}</small></div>)}
    {item.features.length>100&&<small>First 100 features shown</small>}
    <p className="seq-mono break-all">{item.seq}</p>
  </div>;
}

export function WorkspaceDialogs(){
  const {peek,links:focus}=workspace();
  const store=useStore();
  const items=store.items();
  const current=items.find(i=>i.id===(peek??focus));
  if(!current)return null;
  const close=()=>workspace.setState({peek:undefined,links:undefined});
  const show=(id:string)=>{close();store.setActive(id);};
  const byId=new Map(items.map(i=>[i.id,i]));
  const node=(i:Item)=> <button key={i.id} onClick={()=>show(i.id)} className="relation">
    <Glyph name={isNotebook(i)?'file':isDna(i)?'dna':'protein'}/><span>{i.name}</span>
    <small>{isNotebook(i)?'Notebook':isDna(i)?'DNA':'Protein'}</small></button>;
  const parents=links(current);
  const children=items.filter(i=>links(i).includes(current.id));
  const visited=new Set<string>();
  const branch=(id:string,seen:Set<string>):React.ReactNode=>{
    const item=byId.get(id);
    if(!item)return <p key={id} className="opacity-60">Unavailable · {id}</p>;
    if(seen.has(id)||visited.has(id))return <small key={id}>Already linked · {item.name}</small>;
    visited.add(id);
    return <div key={id}>{node(item)}
      {seen.size<6&&<div className="pl-3 border-l border-current/20">{links(item).map(k=>branch(k,new Set([...seen,id])))}</div>}
    </div>;
  };
  return <Modal wide title={(peek?'Quick Look':'Lineage & links')+' · '+current.name} onClose={close}
    footer={<><button onClick={()=>{close();workspace.setState({side:current.id});}}>Open beside</button>
      <button className="rounded bg-navy px-4 py-1.5 text-white" onClick={()=>show(current.id)}>Open file</button></>}>
    {peek?<div className="max-h-[56vh] overflow-auto"><Preview item={current}/></div>:
    <div className="relations">
      <div><h3>Sources</h3>{parents.length?parents.map(k=>branch(k,new Set([current.id]))):'No sources'}</div>
      <span>→</span><div><h3>Current record</h3>{node(current)}</div><span>→</span>
      <div><h3>Referenced by</h3>{children.length?children.map(i=><div key={i.id}>
        <small>{isNotebook(i)?'Linked from':relationTo(i,current.id)}</small>{node(i)}</div>):'No references'}</div>
    </div>}
  </Modal>;
}

export function Companion({repository}:{repository:React.ReactNode}){
  const {side,layout:config}=workspace();
  const store=useStore();
  const item=store.items().find(i=>i.id===side);
  if(!item&&side!=='@library')return null;
  const stacked=config.stacked;
  return <>
    <div role="separator" tabIndex={0} aria-label="Resize companion" aria-orientation={stacked?'horizontal':'vertical'}
      className="companion-grip" onPointerDown={e=>e.currentTarget.setPointerCapture(e.pointerId)}
      onKeyDown={e=>{
        if(!e.key.startsWith('Arrow'))return;
        e.preventDefault();layout({ratio:Math.min(72,Math.max(25,config.ratio+(['ArrowLeft','ArrowUp'].includes(e.key)?2:-2)))});
      }}
      onPointerMove={e=>{
        if(!e.currentTarget.hasPointerCapture(e.pointerId))return;
        const r=e.currentTarget.parentElement!.getBoundingClientRect();
        layout({ratio:Math.min(72,Math.max(25,100*(stacked?(r.bottom-e.clientY)/r.height:(r.right-e.clientX)/r.width)))});
      }}/>
    <aside aria-label="Companion" className="companion" style={{flexBasis:config.ratio+'%'}}>
      <header><select aria-label="Companion document" value={side} onChange={e=>workspace.setState({side:e.target.value})}>
        <option value="@library">Primer library</option>
        {store.items().map(i=><option key={i.id} value={i.id}>{i.name}</option>)}</select>
        <button title="Switch split direction" onClick={()=>layout({stacked:!stacked})}>{stacked?'◫':'⬒'}</button>
        {item&&<button onClick={()=>{workspace.setState({side:store.activeId??undefined});store.setActive(item.id);}}>Swap</button>}
        <button aria-label="Close companion" onClick={()=>workspace.setState({side:undefined})}>×</button></header>
      <div className="overflow-auto">{item?<Preview item={item}/>:repository}</div>
    </aside></>;
}
