import { useEffect, useLayoutEffect, useRef, useState } from 'react';

export type Action = { label: string; hint?:string; disabled?: boolean } & (
  { run: () => void; children?: never } | { children: Action[]; run?: never }
);

export function ActionMenu({ label, x, y, actions, close, trigger }: {
  label: string; x: number; y: number; actions: Action[]; close: () => void; trigger?: HTMLElement;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [sub,setSub] = useState('');
  const [pos,setPos] = useState({left:x,top:y});
  useLayoutEffect(()=>{
    const box = ref.current!;
    setPos({left:Math.max(4,Math.min(x,innerWidth-box.offsetWidth-4)),
      top:Math.max(4,Math.min(y,innerHeight-box.offsetHeight-4))});
    box.focus({preventScroll:true});
  },[x,y]);
  useEffect(()=>{
    const away=(e:Event)=>{
      if(!ref.current?.contains(e.target as Node) && !trigger?.contains(e.target as Node)) close();
    };
    window.addEventListener('pointerdown',away);
    window.addEventListener('resize',close);
    // Focusing a cell may queue a scroll event before its context menu opens.
    const frame=requestAnimationFrame(()=>window.addEventListener('scroll',close,true));
    window.addEventListener('blur',close);
    return ()=>{
      window.removeEventListener('pointerdown',away);
      window.removeEventListener('resize',close);
      cancelAnimationFrame(frame);
      window.removeEventListener('scroll',close,true);
      window.removeEventListener('blur',close);
    };
  },[close,trigger]);
  const style='rounded-md border border-current/10 bg-white py-1 text-[13px] text-navy shadow-lg dark:bg-navy-700 dark:text-white';
  function entries(list:Action[], nested=false):React.ReactNode {
    return list.map((action,i)=><div key={action.label} className="relative"
      onMouseEnter={()=>{if(!nested)setSub(action.children?action.label:'');}}>
      <button role="menuitem" disabled={action.disabled} aria-haspopup={action.children?'menu':undefined}
        aria-expanded={action.children?sub===action.label:undefined}
        className="flex w-full items-center justify-between gap-3 whitespace-nowrap px-3 py-2 text-left hover:bg-teal/10 focus-visible:bg-teal/15 disabled:opacity-40"
        onClick={()=>{
          if(action.children) setSub(action.label);
          else {close();action.run();}
        }}>
        {action.label}{action.children && <span aria-hidden>›</span>}
      </button>
      {action.children && sub===action.label &&
        <div role="menu" aria-label={action.label} className={style+' absolute z-10 min-w-44 '+(pos.left>=185?'right-full':'left-full')}
          style={{top:Math.min(-4,innerHeight-pos.top-i*35-action.children.length*36-20)}}>
          {action.hint && <p className="px-3 py-1 text-xs opacity-75">{action.hint}</p>}
          {entries(action.children,true)}
        </div>}
    </div>);
  }
  return <div ref={ref} tabIndex={-1} role="menu" aria-label={label} style={pos}
    className={style+' fixed z-[120] w-44 outline-none'}
    onContextMenu={e=>e.preventDefault()}
    onKeyDown={e=>{
      if(e.key==='Escape'||e.key==='Tab'){close();trigger?.focus();return;}
      const current=(e.target as HTMLElement).closest<HTMLElement>('[role=menu]')!;
      const buttons=Array.from(current.querySelectorAll<HTMLButtonElement>(':scope > div > button:enabled'));
      const index=buttons.indexOf(e.target as HTMLButtonElement);
      if(e.key==='ArrowDown'||e.key==='ArrowUp'){
        e.preventDefault();
        buttons[(index+(e.key==='ArrowDown'?1:index===-1?0:-1)+buttons.length)%buttons.length]?.focus();
      }else if(e.key==='ArrowRight' && buttons[index]?.hasAttribute('aria-haspopup')){
        const button=buttons[index]!;
        button.click();
        requestAnimationFrame(()=>button.parentElement?.querySelector<HTMLButtonElement>('div button:enabled')?.focus());
      }else if(e.key==='ArrowLeft' && current!==ref.current){
        (current.previousElementSibling as HTMLElement)?.focus();setSub('');
      }
    }}>{entries(actions)}</div>;
}
