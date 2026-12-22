import {selectionPieces} from './siteSelection';
import {useLayoutEffect,useState,type RefObject} from 'react';
import {workspace,mark,layout} from './Workspace';
import {featureColor,type DnaSequence} from '../core/types';
import type {Selection} from '../state/store';

export function Navigator({doc,viewport,selection,place,perLine}:{doc:DnaSequence;viewport:RefObject<HTMLDivElement|null>;
  selection:Selection|null;place:(pos:number)=>void;perLine:number}){
  const [window,setWindow]=useState({top:0,size:1});
  const bookmarks=workspace(s=>s.library.marks[doc.id])??[];
  const length=doc.seq.length;
  useLayoutEffect(()=>{
    const el=viewport.current;
    if(!el)return;
    const update=()=>{
      const rows=el.querySelectorAll<HTMLElement>('[data-line]');
      if(!rows.length)return;
      const rect=el.getBoundingClientRect();
      // Track visible rows by coordinate. Feature-rich rows can be much taller.
      function position(y:number){
        let lo=0,hi=rows.length;
        while(lo<hi){
          const mid=(lo+hi)>>>1;
          if(rows[mid]!.getBoundingClientRect().bottom<y)lo=mid+1;
          else hi=mid;
        }
        if(lo===rows.length)return 1;
        const r=rows[lo]!.getBoundingClientRect();
        return (lo+Math.max(0,(y-r.top)/Math.max(r.height,1)))/rows.length;
      }
      const top=position(rect.top);
      setWindow({top,size:position(rect.bottom)-top});
    };
    const observer=new ResizeObserver(update);
    observer.observe(el);
    if(el.firstElementChild)observer.observe(el.firstElementChild);
    el.addEventListener('scroll',update);
    update();
    return ()=>{observer.disconnect();el.removeEventListener('scroll',update);};
  },[viewport,perLine,length,doc]);
  function jump(n:number){
    const start=Math.floor(n/perLine)*perLine;
    viewport.current?.querySelector('[data-line="'+start+'"]')?.scrollIntoView({block:'center',inline:'nearest'});
    place(n);
  }
  function seek(e:React.PointerEvent<HTMLElement>){
    const r=e.currentTarget.getBoundingClientRect();
    jump(Math.min(length-1,Math.max(0,Math.floor((e.clientY-r.top)*length/r.height))));
  }
  if(!length)return null;
  const pct=(n:number)=>100*n/length+'%';
  return <aside className="mini" aria-label="Sequence overview">
    <div className="overview-track" role="slider" aria-label="Sequence minimap" aria-valuemin={1}
      aria-valuemax={length} aria-valuenow={Math.min(length,1+Math.floor(length*window.top))} tabIndex={0}
      onKeyDown={e=>{
        if(['ArrowUp','ArrowDown','Home','End'].includes(e.key)){
          e.preventDefault();e.stopPropagation();
          const pos=e.key==='Home'?0:e.key==='End'?length-1:Math.round(length*window.top)+(e.key==='ArrowUp'?-perLine:perLine);
          jump(Math.max(0,Math.min(length-1,pos)));
        }
      }}
      onPointerDown={e=>{e.currentTarget.setPointerCapture(e.pointerId);seek(e);}}
      onPointerMove={e=>{if(e.currentTarget.hasPointerCapture(e.pointerId))seek(e);}}>
      {doc.features.flatMap((f,i)=>{
        const segment=(start:number,end:number)=><i key={f.id+':'+start} style={{top:pct(start),height:pct(end-start),
          background:featureColor(f),left:3+5*(i%3)}} title={f.name}/>;
        return f.end<f.start?[segment(f.start,length),segment(0,f.end)]:[segment(f.start,f.end)];
      })}
      <div className="mini-window" style={{top:100*window.top+'%',height:100*window.size+'%'}}/>
      {selectionPieces(selection,length).map(p=><div key={p.start} className="mini-focus" style={{top:pct(p.start),height:pct(p.end-p.start)}}/>)}
    </div>
    {bookmarks.filter(p=>p<length).map(p=><button key={p} title={'Bookmark · '+(p+1)} style={{top:pct(p)}} onClick={()=>jump(p)}>◆</button>)}
  </aside>;
}

export function SequenceTools({doc,pos}:{doc:DnaSequence;pos:number}){
  pos=Math.max(0,Math.min(pos,doc.seq.length-1));
  const active=workspace(s=>s.library.marks[doc.id]?.includes(pos));
  const mini=workspace(s=>s.layout.mini);
  return <div className="sequence-tools">
    <button aria-pressed={!!active} disabled={!doc.seq.length} title={(active?'Remove bookmark at ':'Bookmark position ')+(pos+1)}
      onClick={()=>mark(doc.id,pos)}>{active?'★':'☆'}</button>
    <button aria-pressed={mini} aria-label="Toggle minimap" title="Toggle minimap" onClick={()=>layout({mini:!mini})}>
      <svg width="16" height="16" viewBox="0 0 18 18" stroke="currentColor" fill="none" strokeWidth="1.5">
        <rect x="2" y="2" width="14" height="14" rx="2"/><path d="M10 2v14M12 6h2m-2 3h2"/></svg>
    </button>
  </div>;
}
