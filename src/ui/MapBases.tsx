import {useRef, type KeyboardEvent, type MouseEvent} from 'react';
import {complement} from '../core/sequence';
import {useStore} from '../state/store';

/** Both maps share the sequence editor's zero-based insertion point. */
export function useMapCaret(n:number, circular:boolean, enabled:boolean, reveal:(at:number)=>void){
  const cursor=useStore(s=>s.cursor);
  const selection=useStore(s=>s.selection);
  const anchor=useRef<number|null>(null);
  function move(to:number,extend:boolean){
    const state=useStore.getState();
    if(!extend || !selection || (anchor.current!==selection.start && anchor.current!==selection.end)){
      anchor.current=extend ? selection?.start ?? cursor ?? to : to;
    }
    const from=anchor.current!;
    if(extend && from!==to){
      state.select({start:Math.min(from,to),end:Math.max(from,to),strand:1});
    }else state.placeCursor(to);
    reveal(to);
  }
  function key(e:KeyboardEvent<SVGSVGElement>){
    if(!enabled || e.altKey || e.metaKey || e.ctrlKey || cursor===null)return;
    const step=e.key==='ArrowLeft'?-1:e.key==='ArrowRight'?1:0;
    if(!step)return;
    e.preventDefault();
    e.stopPropagation();
    const active=selection && selection.end===anchor.current ? selection.start : cursor;
    let next=selection && !e.shiftKey ? (step<0?selection.start:selection.end) : active+step;
    // Range selections are contiguous, even on a circular document.
    if(circular && !e.shiftKey)next=(next+n)%n;
    move(Math.max(0,Math.min(n,next)),e.shiftKey);
  }
  function click(e:MouseEvent<SVGGElement>,index:number){
    e.stopPropagation();
    const matrix=e.currentTarget.getScreenCTM();
    if(!matrix)return;
    const local=new DOMPoint(e.clientX,e.clientY).matrixTransform(matrix.inverse());
    const boundary=index+(local.x>0?1:0);
    e.currentTarget.ownerSVGElement?.focus({preventScroll:true});
    move(circular && !e.shiftKey ? boundary%n : boundary,e.shiftKey);
  }
  return {click,move,at:enabled && !selection?cursor:null,events:{tabIndex:enabled?0:undefined,onKeyDown:key}};
}

export function MapBase({base,pitch,showComplement}:{base:string;pitch:number;showComplement:boolean}){
  return <g className="seq-mono cursor-text" textAnchor="middle" fill="currentColor" fontSize={Math.min(16,pitch*.95)}>
    <rect x={-pitch/2} width={pitch} y={-20} height={42} fill="transparent"/>
    <text y={-5}>{base}</text>
    {showComplement&&<text y={17} opacity=".68">{complement(base)}</text>}
  </g>;
}

export function MapCaret({at,transform}:{at:number;transform:string}){
  return <rect data-map-caret={at} transform={transform} x={-1} y={-21} width={2} height={42}
    fill="currentColor" className="pointer-events-none"/>;
}
