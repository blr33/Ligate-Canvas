import {usePreferences} from './Settings';
import {useEffect,useState} from 'react';

export function copied(text:string){
  if(!usePreferences.getState().preview)return;
  window.dispatchEvent(new CustomEvent('ligate-copied',{detail:text.slice(0,24)+(text.length>24?'…':'')}));
}

export function CopyNotice(){
  const [preview,setPreview]=useState('');
  useEffect(()=>{
    let timer:number;
    function show(event:Event){
      setPreview((event as CustomEvent<string>).detail);
      window.clearTimeout(timer);
      timer=window.setTimeout(()=>setPreview(''),2200);
    }
    window.addEventListener('ligate-copied',show);
    return ()=>{window.removeEventListener('ligate-copied',show);window.clearTimeout(timer);};
  },[]);
  return preview?<div role="status" className="pointer-events-none fixed bottom-12 left-1/2 z-[150] -translate-x-1/2 rounded-md bg-navy px-4 py-2 text-xs text-white shadow-lg">
    Copied to clipboard: <span className="seq-mono">{preview}</span>
  </div>:null;
}
