import {useEffect,useRef,useState} from 'react';

type Choice={name:string;run:()=>void};
export type Group={name:string;icon:string;items:Choice[];run?:()=>void};
export function Launcher({anchor,groups,close}:{anchor:HTMLElement;groups:Group[];close:()=>void}){
  const ref=useRef<HTMLDivElement>(null);
  const [query,setQuery]=useState('');
  const [active,setActive]=useState('');
  const rect=anchor.getBoundingClientRect();
  const small=innerWidth<610;
  const left=small?8:Math.min(rect.right+5,innerWidth-520);
  const top=Math.max(6,Math.min(rect.top,innerHeight-510));
  const search=query.trim().toLowerCase();
  const choices=groups.flatMap(g=>g.items.filter(i=>(g.name+' '+i.name).toLowerCase().includes(search)));
  const group=groups.find(g=>g.name===active);
  useEffect(()=>{
    function away(e:PointerEvent){if(!ref.current?.contains(e.target as Node)&&!anchor.contains(e.target as Node))close();}
    window.addEventListener('pointerdown',away);
    return ()=>window.removeEventListener('pointerdown',away);
  },[anchor,close]);
  const row='flex w-full items-center gap-3 px-4 py-2.5 text-left hover:bg-teal/10 focus-visible:bg-teal/15';
  const box='rounded-lg border border-current/10 bg-white text-[13px] shadow-xl dark:bg-navy-700';
  function entry(item:Choice){
    return <button key={item.name} className={row} onClick={()=>{close();item.run();}}>{item.name}</button>;
  }
  return <div ref={ref} role="dialog" aria-label="Create new" className={'fixed z-[130] w-[min(244px,94vw)] '+box} style={{left,top}}
    onKeyDown={e=>{
      if(e.key==='Escape'){close();anchor.focus();}
      if(e.key==='Enter' && e.target instanceof HTMLInputElement && search && choices[0]){close();choices[0].run();}
      if(e.key==='ArrowLeft' && !(e.target instanceof HTMLInputElement))setActive('');
    }}>
    <div className="border-b border-current/10 p-2">
      <input type="search" autoFocus aria-label="Search creation commands" placeholder="Search" className="w-full rounded border border-current/20 bg-transparent px-3 py-2 outline-teal"
        value={query} onChange={e=>{setQuery(e.target.value);setActive('');}}/>
    </div>
    <div className="max-h-[calc(100vh-86px)] overflow-auto py-1">
      {search?choices.length?choices.map(entry):<p className="p-3 opacity-60">No matching commands</p>:
        small&&group?<><button className={row} onClick={()=>setActive('')}>‹ Back</button>{group.items.map(entry)}</>:
        groups.map((g,i)=><button key={g.name} aria-haspopup={g.items.length>1?'true':undefined}
          className={row+(active===g.name?' bg-teal/10':'')+([1,3,8].includes(i)?' border-t border-current/10':'')}
          onMouseEnter={()=>{if(!small)setActive(g.items.length>1?g.name:'');}}
          onKeyDown={e=>{if(e.key==='ArrowRight'&&g.items.length>1){setActive(g.name);requestAnimationFrame(()=>ref.current?.querySelector<HTMLButtonElement>('[data-sub] button')?.focus());}}}
          onClick={()=>{const run=g.run??(g.items.length===1?g.items[0]?.run:null);if(run){close();run();}else setActive(g.name);}}>
          <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round" strokeLinecap="round" aria-hidden><path d={g.icon}/></svg>
          {g.name}{g.items.length>1&&<span className="ml-auto" aria-hidden>›</span>}
        </button>)}
    </div>
    {!small&&group&&<div data-sub className={'absolute left-full max-h-[65vh] w-64 overflow-auto py-1 '+box}
      style={{top:Math.min(55+groups.indexOf(group)*39,Math.max(0,innerHeight-top-group.items.length*48-18))}}>
      {group.items.map(entry)}
    </div>}
  </div>;
}
