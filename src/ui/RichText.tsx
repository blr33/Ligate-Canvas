import {useStore} from "../state/store";
import { useLayoutEffect, useRef, useState } from 'react';
import type { NoteBlock } from '../core/types';
import { clean, escapeText } from './NotePrint';

type TextBlock = Extract<NoteBlock,{kind:'text'}>;
const actions = [
  ['Bold','bold','B'],['Italic','italic','I'],['Underline','underline','U'],['Strike','strikeThrough','S'],
  ['Link','createLink','↗'],['Code block','code','</>'],['Text color','color','A ▾'],
  ['Subscript','subscript','x₂'],['Superscript','superscript','x²'],
  ['Bullets','insertUnorderedList','• ☰'],['Numbered list','insertOrderedList','1.'],['Checklist','checklist','☑'],
  ['Increase font size','larger',''],['Decrease font size','smaller',''],
  ['Outdent','outdent','←'],['Indent','indent','→'],['Clear formatting','removeFormat','Clear'],
] as const;

const keys:Record<string,string>={
  bold:'B',italic:'I',underline:'U',createLink:'K',strikeThrough:'⇧X',larger:'⇧.',smaller:'⇧,',
  insertOrderedList:'⇧7',insertUnorderedList:'⇧8',checklist:'⇧9',indent:']',outdent:'[',
  subscript:',',superscript:'.',removeFormat:'\\',
};
function hint(label:string,cmd:string){
  const key=keys[cmd];
  return key?label+' (⌘'+key+')':label;
}

// Keep only one checkbox on each task when the browser splits a list item.
function tasks(node:HTMLElement){
  for(const li of node.querySelectorAll('li')){
    const boxes=li.querySelectorAll<HTMLInputElement>(':scope > input[type=checkbox]');
    if(!li.parentElement?.hasAttribute('data-checklist')){
      boxes.forEach(box=>box.remove());
      continue;
    }
    if(!boxes.length){
      const box=document.createElement('input');
      box.type='checkbox';box.contentEditable='false';
      li.prepend(box);
    }else boxes.forEach((box,i)=>{if(i)box.remove();});
  }
}

export function RichText({block,onChange}: {block:TextBlock; onChange:(next:TextBlock)=>void}) {
  const locked=useStore(s=>s.readOnly);
  const editor = useRef<HTMLDivElement>(null);
  const previous = useRef<TextBlock | null>(null);
  useLayoutEffect(() => {
    if (previous.current === block || !editor.current) return;
    editor.current.innerHTML = block.html === undefined ? escapeText(block.text) : clean(block.html);
    previous.current = block;
  },[block]);

  const sync = () => {
    if(locked)return;
    const node = editor.current!;
    tasks(node);
    const next = {...block,text:node.innerText,html:clean(node.innerHTML)};
    previous.current = next;
    onChange(next);
  };
  function run(cmd:string, value?:string) {
    if(useStore.getState().readOnly)return;
    editor.current?.focus();
    if (cmd === 'createLink') {
      value = window.prompt('Link URL (https://, http:// or mailto:)')?.trim();
      if (!value || !/^(https?:\/\/|mailto:)/i.test(value)) return;
    }
    document.execCommand(cmd,false,value);
  }
  return <div className="w-full">
    <div ref={editor} className="note-text min-h-28 px-1 py-1 text-[14px] leading-6 wrap-anywhere whitespace-pre-wrap outline-none"
      aria-label="Entry text" role="textbox" aria-multiline aria-readonly={locked} contentEditable={!locked} suppressContentEditableWarning
      onKeyDown={e=>{
        const bracket=(e.metaKey||e.ctrlKey) && (e.key==='['||e.key===']');
        if(!bracket && e.key!=='Tab')return;
        e.preventDefault();e.stopPropagation();
        run(e.key==='['||(e.key==='Tab'&&e.shiftKey)?'outdent':'indent');
      }}
      onInput={e=>{
        const el=e.target;
        if(el instanceof HTMLInputElement)el.toggleAttribute('checked',el.checked);
        sync();
      }} onDrop={e=>e.preventDefault()} onPaste={e=>{
        e.preventDefault();
        const html = e.clipboardData.getData('text/html');
        if (html) run('insertHTML',clean(html));
        else run('insertText',e.clipboardData.getData('text/plain'));
      }}/>
  </div>;
}

export function TextTools({area,menu,setMenu}:{area:React.RefObject<HTMLDivElement|null>;menu:string|null;setMenu:(menu:"color"|"more"|null)=>void}) {
  const [style,setStyle]=useState('p');
  const last=useRef<HTMLElement|null>(null);
  useLayoutEffect(()=>{
    const container=area.current;
    function focus(e:FocusEvent){
      if(e.target instanceof HTMLElement && e.target.matches('.note-text')) last.current=e.target;
    }
    function changed(){
      const node=window.getSelection()?.anchorNode;
      const el=node instanceof Element?node:node?.parentElement;
      if(el?.closest('.note-text') && container?.contains(el))setStyle(el.closest('h2,h3,h4')?.tagName.toLowerCase()??'p');
    }
    document.addEventListener('selectionchange',changed);
    container?.addEventListener('focusin',focus);
    return ()=>{container?.removeEventListener('focusin',focus);document.removeEventListener('selectionchange',changed);};
  },[area]);
  function run(cmd:string,value?:string){
    if(useStore.getState().readOnly)return;
    const target=last.current?.isConnected?last.current:area.current?.querySelector<HTMLElement>('.note-text');
    if(!target)return;
    target.focus();
    if(cmd==='checklist'||cmd==='insertUnorderedList'||cmd==='insertOrderedList'){
      const current=()=>{
        const node=window.getSelection()?.anchorNode;
        const element=node instanceof Element?node:node?.parentElement;
        return element?.closest('ul,ol');
      };
      let list=current();
      const wasTasks=list?.hasAttribute('data-checklist');
      if(cmd==='checklist'&&!wasTasks){
        if(list?.tagName!=='UL')document.execCommand('insertUnorderedList');
        list=current();
        list?.setAttribute('data-checklist','true');
        tasks(target);
      }else{
        list?.removeAttribute('data-checklist');
        tasks(target);
        if(!(wasTasks&&cmd==='insertUnorderedList'))document.execCommand(cmd==='checklist'?'insertUnorderedList':cmd);
      }
      target.dispatchEvent(new Event('input',{bubbles:true}));
      return;
    }
    if(cmd==='larger'||cmd==='smaller'){
      const size=Number(document.queryCommandValue('fontSize'))||3;
      document.execCommand('fontSize',false,String(Math.min(7,Math.max(1,size+(cmd==='larger'?1:-1)))));
      return;
    }
    if(cmd==='code'){
      const anchor=window.getSelection()?.anchorNode;
      const el=anchor instanceof Element?anchor:anchor?.parentElement;
      document.execCommand('formatBlock',false,el?.closest('pre')?'p':'pre');
      return;
    }
    if(cmd==='createLink'){
      value=window.prompt('Link URL')?.trim();
      if(!value || !/^(https?:\/\/|mailto:)/i.test(value))return;
    }
    document.execCommand(cmd,false,value);
  }
  useLayoutEffect(()=>{
    const container=area.current;
    function key(e:KeyboardEvent){
      if(!(e.metaKey||e.ctrlKey)||e.altKey||e.isComposing||e.defaultPrevented||
        !(e.target instanceof Element)||!e.target.closest('.note-text'))return;
      const key=({Period:'.',Comma:',',Digit7:'7',Digit8:'8',Digit9:'9'} as Record<string,string>)[e.code]??e.key.toUpperCase();
      const shortcut=(e.shiftKey?'⇧':'')+key;
      const command=Object.keys(keys).find(k=>keys[k]===shortcut);
      if(!command)return;
      e.preventDefault();e.stopPropagation();
      run(command);
    }
    container?.addEventListener('keydown',key);
    return ()=>container?.removeEventListener('keydown',key);
  });
  const button="rounded px-2 py-1 hover:bg-current/10";
  const pop="absolute right-0 top-full z-30 mt-1 rounded-md border border-current/10 bg-white p-1 shadow-lg dark:bg-navy-700";
  const icons:Record<string,string>={
    createLink:'M8 6l2-2a4 4 0 0 1 6 6l-2 2M12 14l-2 2a4 4 0 0 1-6-6l2-2M7 13l6-6',
    insertUnorderedList:'M2 4h1m4 0h11M2 10h1m4 0h11M2 16h1m4 0h11',
    insertOrderedList:'M2 3h1v5M1 12h3l-3 5h3M8 5h10M8 15h10'
  };
  return (
    <div role="toolbar" aria-label="Text formatting" className="flex flex-wrap items-center font-medium">
      <label className={button+" relative font-serif"} data-hint="Paragraph style · Larger ⌘⇧. · Smaller ⌘⇧,">
        {style==='p'?'H':'H'+(Number(style[1])-1)} ▾
        <select aria-label="Paragraph style" className="absolute inset-0 w-full cursor-pointer opacity-0"
          value={style} onChange={e=>{setStyle(e.target.value);run('formatBlock',e.target.value);}}>
          <option value="p">Normal text</option><option value="h2">Heading 1</option>
          <option value="h3">Heading 2</option><option value="h4">Heading 3</option>
        </select>
      </label>
      {actions.slice(0,-5).map(([label,cmd,icon]) => cmd==='color'?
        <div key={label} className="relative">
          <button className={button} aria-label={label} title={label} aria-expanded={menu==='color'}
            onMouseDown={e=>e.preventDefault()} onClick={()=>setMenu(menu==='color'?null:'color')}>{icon}</button>
          {menu==='color'&&<div className={pop+' flex gap-2 p-2'}>
            {['#182438','#235be0','#bc3444','#087c68'].map(color=><button key={color} aria-label={'Text color '+color}
              className="size-4 rounded-full" style={{backgroundColor:color}}
              onMouseDown={e=>e.preventDefault()} onClick={()=>{setMenu(null);run('foreColor',color);}}/>)}
          </div>}
        </div>:
        <button key={label} data-hint={hint(label,cmd)} aria-label={label} className={button}
          onMouseDown={e=>e.preventDefault()} onClick={()=>{setMenu(null);run(cmd);}}>
          {icons[cmd]?<svg width="16" height="16" viewBox="0 0 20 20" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" fill="none" aria-hidden><path d={icons[cmd]}/></svg>:
            cmd==='bold'?<b>B</b>:cmd==='italic'?<i>I</i>:cmd==='underline'?<u>U</u>:cmd==='strikeThrough'?<s>S</s>:icon}
        </button>)}
      <div className="relative">
        <button className={button} data-hint="More · Indent ⌘] · Outdent ⌘[" aria-expanded={menu==='more'} onMouseDown={e=>e.preventDefault()}
          onClick={()=>setMenu(menu==='more'?null:'more')}>More ▾</button>
        {menu==='more'&&<div className={pop+' w-40 text-xs'}>
          {actions.slice(-5).map(([label,cmd])=><button key={cmd} data-hint={hint(label,cmd)} className={button+' w-full text-left'}
            onMouseDown={e=>e.preventDefault()} onClick={()=>{setMenu(null);run(cmd);}}>{label}</button>)}
        </div>}
      </div>
    </div>
  );
}
