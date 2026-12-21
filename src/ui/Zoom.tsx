import {useEffect,useRef,type RefObject} from 'react';
import {useStore} from '../state/store';

type Pane='sequenceZoom'|'linearZoom'|'zoom';
export function useZoom(ref:RefObject<HTMLDivElement|null>,pane:Pane,rotate=false){
  const zoom=useStore(s=>s[pane]);
  const min=pane==='sequenceZoom'?.75:1;
  const max=pane==='sequenceZoom'?2:pane==='linearZoom'?6:4;
  const origin=useRef(1);
  const change=(value:number,continuous=false)=>{
    const next=Math.round(Math.max(min,Math.min(max,value))*100)/100;
    useStore.getState().adjustMap(pane,next,continuous);
  };
  useEffect(()=>{
    const el=ref.current;
    if(!el)return;
    function wheel(e:WheelEvent){
      const state=useStore.getState();
      const amount=(Math.abs(e.deltaX)>Math.abs(e.deltaY)?e.deltaX:e.deltaY)*(e.deltaMode===1?16:1);
      if(e.ctrlKey||e.metaKey){
        e.preventDefault();
        change(state[pane]*Math.exp(-amount*.008),true);
      }else if(rotate&&!e.shiftKey){
        e.preventDefault();
        const arc=el?.querySelector<SVGSVGElement>('[data-arc-map]');
        const step=arc?-Number(arc.dataset.step):.003;
        state.adjustMap('rotation',(state.rotation+amount*step)%(Math.PI*2),true);
      }else if(pane==='linearZoom'&&el && el.scrollWidth>el.clientWidth && Math.abs(e.deltaY)>Math.abs(e.deltaX) &&
        (el.scrollHeight<=el.clientHeight || (amount<0?el.scrollTop<=0:el.scrollTop+el.clientHeight>=el.scrollHeight-1))){
        e.preventDefault();el.scrollLeft+=amount;
      }
    }
    function start(e:Event){e.preventDefault();origin.current=useStore.getState()[pane];}
    function pinch(e:Event){e.preventDefault();change(origin.current*(e as Event & {scale:number}).scale,true);}
    el.addEventListener('wheel',wheel,{passive:false});
    el.addEventListener('gesturestart',start,{passive:false});
    el.addEventListener('gesturechange',pinch,{passive:false});
    return ()=>{
      el.removeEventListener('wheel',wheel);
      el.removeEventListener('gesturestart',start);
      el.removeEventListener('gesturechange',pinch);
    };
  },[ref,pane,rotate]);
  const name=pane==='zoom'?'Plasmid':pane==='linearZoom'?'Linear map':'Sequence';
  const suffix=pane==='zoom'?'':' '+name.toLowerCase();
  const step=pane==='sequenceZoom'?.125:.25;
  const controls=<div role="group" aria-label={name+' zoom'} className="flex w-fit shrink-0 items-center gap-1 rounded bg-white/95 text-[11px] dark:bg-navy-700">
    <button aria-label={'Zoom out'+suffix} disabled={zoom<=min} className="px-1.5 text-base disabled:opacity-35" onClick={()=>change(zoom-step)}>−</button>
    <input type="range" className="h-3 w-16 cursor-pointer accent-teal" min={min} max={max} step=".01" value={zoom}
      aria-label={name+' scale'} aria-valuetext={Math.round(zoom*100)+'%'} onChange={e=>change(Number(e.target.value),true)}/>
    <button aria-label={'Zoom in'+suffix} disabled={zoom>=max} className="px-1.5 text-base disabled:opacity-35" onClick={()=>change(zoom+step)}>+</button>
    <button aria-label={pane==='zoom'?'Fit map':'Reset'+suffix+' zoom'} title="Reset view" className="min-w-10 tabular-nums opacity-70"
      onClick={()=>pane==='zoom'?useStore.getState().setDisplay({zoom:1,rotation:0}):change(1)}>{Math.round(zoom*100)}%</button>
  </div>;
  return {zoom,controls};
}
