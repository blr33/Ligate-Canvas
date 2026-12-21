import {usePreferences} from './Settings';
import { useEffect, useMemo, useRef, useState } from 'react';
import { search, type SearchMode,type SearchHit } from '../core/search';
import type { Item } from '../core/types';
import {useStore,type Selection } from '../state/store';

const icons={
  workspace:'M2 3h6v6H2zM12 3h6v6h-6zM2 12h6v6H2zM12 12h6v6h-6z',
  project:'M2 6h16v11H2zM7 6V3h6v3M2 10h16M10 9v3',
  folder:'M2 4h6l2 2h8v11H2zM2 9h16',
  file:'M4 2h8l4 4v12H4zM11 2v5h5M7 11h6M7 14h4',
  current:'M10 1v5m0 8v5M1 10h5m8 0h5M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0',
};
function Icon({kind}:{kind:keyof typeof icons}){
  return <svg className="shrink-0 opacity-75" width="15" height="15" viewBox="0 0 20 20" fill="none"
    stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" aria-hidden><path d={icons[kind]}/></svg>;
}

export default function SearchPanel({ workspace,items, onOpen, onClose }: {
  workspace:string;
  items: Item[];
  onOpen: (itemId: string, selection: Selection | null) => void;
  onClose: () => void;
}) {
  const [query, setQuery] = useState('');
  const [mode,setMode]=useState<SearchMode>(()=>usePreferences.getState().search);
  const [where,setWhere]=useState(()=>usePreferences.getState().currentFile&&useStore.getState().activeId?'current':'workspace');
  const {activeId,folders,folderOf}=useStore();
  const paths=useMemo(()=>{
    const lookup=new Map(folders.map(f=>[f.id,f]));
    function parents(id?:string){
      const result:string[]=[];
      while(id && lookup.has(id) && !result.includes(id)){
        result.unshift(id);
        id=lookup.get(id)?.parentId??undefined;
      }
      return result;
    }
    return {parents,label:(id?:string)=>parents(id).map(k=>lookup.get(k)?.name).join(' / ')};
  },[folders]);
  const [browsing,setBrowsing]=useState(false);
  const [collapsed,setCollapsed]=useState<Set<string>>(()=>new Set());
  const current=items.find(i=>i.id===activeId);
  const folder=folders.find(f=>f.id===where);
  const file=items.find(i=>'file:'+i.id===where);
  const selected=(folder || file || (where==='current' && current)) ? where : 'workspace';
  const scope=folder?items.filter(i=>paths.parents(folderOf[i.id]).includes(folder.id)):
    file?[file]:selected==='current'&&current?[current]:items;
  const kind=folder?(folder.project?'project':'folder'):file?'file':selected==='current'?'current':'workspace';
  const name=folder?.name??file?.name??(selected==='current'?current?.name:'All files');
  const hints={All:'Names, notes, or 8+ bases',Files:'File names',Features:'Annotations or primers',Bases:'Bases on either strand'};
  const box=useRef<HTMLInputElement>(null);
  const picker=useRef<HTMLDivElement>(null);
  const trigger=useRef<HTMLButtonElement>(null);
  useEffect(()=>{box.current?.focus();},[]);
  useEffect(()=>{
    function escape(e:KeyboardEvent){
      if(e.key!=='Escape')return;
      if(browsing){setBrowsing(false);trigger.current?.focus();}
      else onClose();
    }
    function outside(e:PointerEvent){
      if(!picker.current?.contains(e.target as Node))setBrowsing(false);
    }
    document.addEventListener('keydown',escape);
    document.addEventListener('pointerdown',outside);
    return ()=>{document.removeEventListener('keydown',escape);document.removeEventListener('pointerdown',outside);};
  },[browsing,onClose]);

  function choice(id:string,label:string,icon:keyof typeof icons,detail?:string){
    return <button className="flex min-w-0 flex-1 items-center gap-2 rounded px-2 py-1.5 text-left hover:bg-current/5 aria-pressed:bg-teal/15"
      aria-pressed={selected===id} title={label} onClick={()=>{
        setWhere(id);setBrowsing(false);box.current?.focus();
      }}>
      <Icon kind={icon}/><span className="truncate">{label}</span>
      {detail&&<span className="ml-auto max-w-[45%] truncate text-[11px] opacity-60">{detail}</span>}
      {selected===id&&<span aria-hidden className="ml-auto">✓</span>}
    </button>;
  }
  function buildTree(){
    const children=new Map<string|null,typeof folders>();
    const files=new Map<string|null,Item[]>();
    for(const f of folders){
      if(!children.has(f.parentId))children.set(f.parentId,[]);
      children.get(f.parentId)!.push(f);
    }
    for(const item of items){
      const parent=folderOf[item.id]??null;
      if(!files.has(parent))files.set(parent,[]);
      files.get(parent)!.push(item);
    }
    return {children,files};
  }
  const tree=browsing?buildTree():null;
  function branch(parent:string|null,depth:number):React.ReactNode{
    if(!tree)return null;
    return <>
      {tree.children.get(parent)?.map(f=>{
        const open=!collapsed.has(f.id);
        const expandable=tree.children.has(f.id)||tree.files.has(f.id);
        return <div key={f.id}>
          <div className="flex items-center" style={{paddingLeft:Math.min(depth,7)*14}}>
            {expandable?<button className="size-5 shrink-0 rounded hover:bg-current/10" aria-expanded={open}
              aria-label={(open?'Collapse ':'Expand ')+f.name} onClick={()=>{
                const next=new Set(collapsed);
                if(open)next.add(f.id);else next.delete(f.id);
                setCollapsed(next);
              }}>{open?'▾':'▸'}</button>:<span className="w-5"/>}
            {choice(f.id,f.name,f.project?'project':'folder')}
          </div>
          {open&&branch(f.id,depth+1)}
        </div>;
      })}
      {tree.files.get(parent)?.map(i=><div key={i.id} className="flex" style={{paddingLeft:20+Math.min(depth,7)*14}}>
        {choice('file:'+i.id,i.name,'file')}
      </div>)}
    </>;
  }

  const result = search(scope,query,mode);
  const byItem = useMemo(() => groupByItem(result.hits), [result.hits]);

  return (
    <aside className="flex w-80 shrink-0 flex-col border-r border-current/10 bg-white dark:bg-navy-700 max-[960px]:absolute max-[960px]:left-12 max-[960px]:z-40 max-[960px]:h-[85vh]" aria-label="Search">
      <div className="space-y-2 px-3 pt-3">
        <div className="flex items-center justify-between text-xs">
          <h2 className="font-semibold">Search</h2>
          <button aria-label="Close search" className="size-6 rounded text-base opacity-65 hover:bg-current/10" onClick={onClose}>×</button>
        </div>
        <input
          ref={box}
          className="w-full rounded border border-current/15 bg-transparent px-2 py-1 text-[12px] outline-none focus:border-teal"
          placeholder={hints[mode]}
          aria-label="Search everything"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        <div ref={picker} className="relative text-xs" onBlur={e=>{
          if(e.relatedTarget && !e.currentTarget.contains(e.relatedTarget))setBrowsing(false);
        }}>
          <button ref={trigger} aria-label={'Search in '+name} aria-expanded={browsing}
            title={folder?paths.label(folder.id):file?[paths.label(folderOf[file.id]),file.name].filter(Boolean).join(' / '):workspace||'All files in this workspace'}
            className="flex w-full items-center gap-2 rounded border border-current/15 px-2 py-1.5 hover:bg-current/5"
            onClick={()=>setBrowsing(!browsing)}>
            <Icon kind={kind}/>
            <span className="truncate">{selected==='current'?'Current file · ':''}{name}</span>
            <span className="ml-auto shrink-0 text-[11px] opacity-60">{scope.length} {scope.length===1?'file':'files'}</span>
            <span aria-hidden>{browsing?'▴':'▾'}</span>
          </button>
          {browsing&&<div role="group" aria-label="Search locations"
            className="absolute inset-x-0 top-full z-30 mt-1 flex max-h-[50vh] flex-col rounded-md border border-current/10 bg-white p-1 shadow-lg dark:bg-navy-700">
            <div className="flex flex-col border-b border-current/10 pb-1">
              {choice('workspace','All files','workspace',workspace.split(/[\\/]/).filter(Boolean).at(-1))}
              {current&&choice('current','Current file','current',current.name)}
            </div>
            <div className="min-h-0 overflow-auto pt-1">{branch(null,0)}</div>
          </div>}
        </div>
        <div className="flex border-b border-current/10" role="group" aria-label="Search level">
          {(['All','Files','Features','Bases'] as const).map(m=><button key={m} className="flex-1 border-b-2 border-transparent py-2 text-xs aria-pressed:border-teal aria-pressed:font-semibold"
            aria-pressed={mode===m} onClick={()=>{setMode(m);box.current?.focus();}}>{m}</button>)}
        </div>
        <p className="px-0.5 pb-2 text-[11px] opacity-70">
          {query.trim() === ''
            ? null
            : mode==='Bases' && /[^ACGTURYSWKMBDHVN\s]/i.test(query)?'Use nucleotide letters only.'
            : result.hits.length === 0
              ? `Nothing matches ${result.asSequence ? `those ${result.query.length} bases` : `\u201c${result.query}\u201d`}.`
              : `${result.hits.length} ${result.hits.length === 1 ? 'match' : 'matches'} in ${byItem.length} ${byItem.length === 1 ? 'file' : 'files'}${result.asSequence ? ', on both strands' : ''}.`}
        </p>
        {result.asSequence && <p className="pb-2 text-[11px] opacity-60">Bases · Up to 20 matches per strand per file</p>}
      </div>

      <div className="min-h-0 flex-1 overflow-auto px-1 pb-3 text-[12px]">
        {byItem.map(([itemName, hits]) => (
          <section key={`${hits[0]?.itemId}`} className="mb-2">
            <h3 className="px-2 py-1 font-medium">{[paths.label(folderOf[hits[0]!.itemId]),itemName].filter(Boolean).join(' / ')}</h3>
            <ul>
              {hits.map((hit, i) => (
                <li key={i}>
                  <button
                    className="w-full rounded px-2 py-1 text-left opacity-75 hover:bg-current/5 hover:opacity-100"
                    onClick={() => onOpen(
                      hit.itemId,
                      hit.start === undefined || hit.end === undefined
                        ? null
                        : { start: hit.start, end: hit.end, strand: hit.strand ?? 1 },
                    )}
                  >
                    <span className="mr-2 text-[10px] uppercase opacity-65">{{name:'File',feature:'Feature',primer:'Primer',sequence:hit.strand?'Bases':'Protein',text:'Note'}[hit.kind]}</span>{hit.detail}
                  </button>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    </aside>
  );
}

function groupByItem(hits: SearchHit[]): Array<[string, SearchHit[]]> {
  const groups = new Map<string, SearchHit[]>();
  for (const hit of hits) {
    const list = groups.get(hit.itemId);
    if (list) list.push(hit);
    else groups.set(hit.itemId, [hit]);
  }
  return [...groups.values()].map(hits=>[hits[0]!.itemName,hits]);
}
