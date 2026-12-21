import {usePreferences} from './Settings';
import {useEffect,useRef} from 'react';

/** One timer for menu and toolbar icons, including dynamically opened panels. */
export function IconHints(){
  const hint=useRef<HTMLDivElement>(null);
  const {hints,delay}=usePreferences();
  useEffect(()=>{
    const box=hint.current!;
    let timer:number;
    let target:HTMLElement|null=null;
    let title:string|null=null;
    function hide(){
      window.clearTimeout(timer);
      if(box.hidePopover && box.matches(':popover-open'))box.hidePopover();
      box.hidden=true;
      if(target && title!==null && !target.hasAttribute('title'))target.title=title;
      target=null;
      title=null;
    }
    function hover(e:PointerEvent){
      if(e.pointerType==='touch'||!(e.target instanceof Element))return;
      const button=e.target.closest<HTMLElement>('[data-hint],button[aria-label],button[title],summary[aria-label]');
      if(button===target)return;
      hide();
      if(!button || button.closest('[data-line]') || (!button.dataset.hint && !button.closest('nav[aria-label="Main"],nav[aria-label="Panels"]') && (button.textContent?.trim().length??0)>2))return;
      const name=button.dataset.hint||button.getAttribute('aria-label')||button.title;
      if(!name)return;
      target=button;
      title=button.getAttribute('title');
      button.removeAttribute('title');
      if(!hints)return;
      timer=window.setTimeout(()=>{
        if(!button.isConnected||!button.matches(':hover'))return hide();
        const rect=button.getBoundingClientRect();
        box.textContent=name;
        box.hidden=false;
        box.showPopover?.();
        box.style.left=Math.max(6,Math.min(innerWidth-box.offsetWidth-6,rect.left+(rect.width-box.offsetWidth)/2))+'px';
        box.style.top=(rect.bottom+box.offsetHeight+9<innerHeight?rect.bottom+5:rect.top-box.offsetHeight-5)+'px';
      },delay);
    }
    document.addEventListener('pointerover',hover);
    document.addEventListener('pointerleave',hide);
    const events=['pointerdown','keydown','scroll','blur','resize'];
    events.forEach(event=>window.addEventListener(event,hide,true));
    return ()=>{
      hide();
      document.removeEventListener('pointerover',hover);
      document.removeEventListener('pointerleave',hide);
      events.forEach(event=>window.removeEventListener(event,hide,true));
    };
  },[hints,delay]);
  return <div ref={hint} hidden popover="manual" role="tooltip" className="pointer-events-none fixed m-0 border-none z-[200] max-w-64 rounded bg-navy px-2 py-1 text-xs text-white shadow-lg"/>;
}
