import {useState} from 'react';
import type {Item,NotebookEntry} from '../core/types';
import Modal,{inputClass} from './Modal';
import {saveBlob} from './Portable';
import {clean} from './NotePrint';

function format(node:Node):string{
  if(node.nodeType===Node.TEXT_NODE)return node.textContent??'';
  if(!(node instanceof HTMLElement))return '';
  const text=Array.from(node.childNodes,format).join('');
  switch(node.tagName){
    case 'H1':case 'H2':case 'H3':return '\n'+'#'.repeat(Number(node.tagName[1]))+' '+text+'\n';
    case 'B':case 'STRONG':return '**'+text+'**';
    case 'I':case 'EM':return '*'+text+'*';
    case 'S':case 'STRIKE':return '~~'+text+'~~';
    case 'LI':return (node.parentElement?.tagName==='OL'?'1. ':'- ')+text+'\n';
    case 'INPUT':return node.hasAttribute('checked')?'[x] ':'[ ] ';
    case 'A':return '['+text+']('+node.getAttribute('href')+')';
    case 'P':case 'DIV':case 'BR':return text+'\n';
    default:return text;
  }
}
export function markdown(entry:NotebookEntry,items:Item[]){
  const blocks=['# '+entry.name];
  const cell=(s:string)=>s.replaceAll('|','\\|').replaceAll('\n','<br>');
  for(const b of entry.blocks){
    if(b.kind==='date')blocks.push('## '+b.date);
    if(b.kind==='text'){
      if(!b.html)blocks.push(b.text);
      else{
        const el=document.createElement('div');
        el.innerHTML=clean(b.html);
        blocks.push(format(el).trim());
      }
    }
    if(b.kind==='image')blocks.push('!['+b.caption.replaceAll(']','\\]')+']('+b.src+')');
    if(b.kind==='table')blocks.push(b.caption+'\n\n'+[b.header,b.header.map(()=>'---'),...b.rows]
      .map(r=>'| '+r.map(cell).join(' | ')+' |').join('\n'));
  }
  if(entry.links.length)blocks.push('## References\n\n'+entry.links.map(id=>'- [['+(items.find(i=>i.id===id)?.name??id)+']]').join('\n'));
  saveBlob(new Blob([blocks.join('\n\n')+'\n'],{type:'text/markdown'}),entry.name+'.md');
}
export function LinkPicker({items,choose,close}:{items:Item[];choose:(i:Item)=>void;close:()=>void}){
  const [query,setQuery]=useState('');
  const matches=items.filter(i=>i.name.toLowerCase().includes(query.toLowerCase()));
  return <Modal title="Link a record" onClose={close}>
    <input autoFocus className={inputClass+' w-full'} placeholder="Search records" value={query}
      onChange={e=>setQuery(e.target.value)} onKeyDown={e=>{if(e.key==='Enter'&&matches[0])choose(matches[0]);}}/>
    <div className="max-h-60 overflow-auto">{matches.map(i=><button key={i.id} className="flex w-full justify-between p-2 hover:bg-teal/10"
      onClick={()=>choose(i)}>{i.name}<small>{i.kind??'dna'}</small></button>)}{!matches.length&&'No matching records'}</div>
  </Modal>;
}
