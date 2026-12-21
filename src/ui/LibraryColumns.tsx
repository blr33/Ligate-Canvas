import { useState } from 'react';
import type { Primer } from '../core/types';
import { meltingTemp } from '../core/primers';
import Modal, { inputClass, primaryButtonClass } from './Modal';
import { usePreferences } from './Settings';

const defaults = [
  {key:'name', label:'Name', width:144},
  {key:'sequence', label:'Sequence (5′ → 3′)', width:308},
  {key:'length', label:'Length', width:84},
  {key:'tm', label:'Tm', width:84},
  {key:'notes', label:'Notes', width:160},
  {key:'date', label:'Date added', width:132},
];
type Layout = { types?:Record<string,string[]>; frozen?:boolean; order:string[]; hidden:string[]; widths:Record<string,number>; extra:string[] };
const initial:Layout = {order:[], hidden:[], widths:{}, extra:[]};
const collator = new Intl.Collator(undefined,{numeric:true,sensitivity:'base'});

export function cellValue(row:Primer,key:string) {
  switch(key){
    case 'name': return row.name;
    case 'sequence': return row.sequence;
    case 'length': return row.sequence.length;
    case 'tm': return meltingTemp(row.sequence);
    case 'date': return row.addedAt ?? '';
    case 'notes': return row.notes ?? '';
    default: return row.fields && Object.hasOwn(row.fields,key.slice(6)) ? row.fields[key.slice(6)] ?? '' : '';
  }
}

export function useLibraryColumns(scope:string, rows:Primer[], arrange:(ids:string[],manual:boolean)=>void) {
  const storageKey='ligate.columns.v1.'+scope;
  const [layout,setLayout]=useState<Layout>(()=>{
    try { return JSON.parse(localStorage.getItem(storageKey)??'null') ?? initial; }
    catch { return initial; }
  });
  const showDate=usePreferences(s=>s.dates);
  const [dialog,setDialog]=useState<'add'|'manage'>();
  const [name,setName]=useState('');
  const [kind,setKind]=useState('Text');
  const [choices,setChoices]=useState('');
  const values=[...new Set(choices.split(',').map(s=>s.trim()).filter(Boolean))];
  const [drag,setDrag]=useState('');
  const [sort,setSort]=useState({key:'',descending:false});
  const extra=new Set([...layout.extra,...rows.flatMap(p=>Object.keys(p.fields??{}))]);
  const all=[...defaults,...Array.from(extra,label=>({key:'field:'+label,label,width:144}))];
  const order=[...new Set([...layout.order,...all.map(c=>c.key)])];
  all.sort((a,b)=>order.indexOf(a.key)-order.indexOf(b.key));
  const visible=all.filter(c=>c.key==='date'?showDate:!layout.hidden.includes(c.key));
  if(!visible.length)visible.push(defaults[0]!);
  function save(patch:Partial<Layout>){
    const next={...layout,...patch};
    setLayout(next);
    try {localStorage.setItem(storageKey,JSON.stringify(next));} catch { /* Session only. */ }
  }
  function reorder(to:string){
    if(!drag || drag===to)return;
    const i=order.indexOf(to);
    order.splice(order.indexOf(drag),1);
    order.splice(i,0,drag);
    save({order});
    setDrag('');
  }
  function sortBy(key:string){
    const descending=sort.key===key&&!sort.descending;
    const sorted=rows.map(p=>({id:p.id,value:cellValue(p,key)})).sort((a,b)=>{
      const cmp=typeof a.value==='number'&&typeof b.value==='number'
        ? a.value-b.value : collator.compare(String(a.value),String(b.value));
      return descending?-cmp:cmp;
    });
    arrange(sorted.map(p=>p.id),true);
    setSort({key,descending});
  }
  const clean=name.trim();
  const invalid=(kind==='Dropdown'&&!values.length)||all.some(c=>c.label.toLowerCase()===clean.toLowerCase()) ||
    /^(sequence|__proto__|constructor|prototype)$/i.test(clean);
  const modal=dialog&&<Modal title={dialog==='add'?'Add column':'Manage columns'} onClose={()=>setDialog(undefined)}>
    {dialog==='add'?<form className="grid gap-3" onSubmit={e=>{
      e.preventDefault();
      if(!clean||invalid)return;
      save({types:{...layout.types,['field:'+clean]:kind==='Dropdown'?[kind,...values]:[kind]},extra:[...extra,clean],order:[...order,'field:'+clean],hidden:layout.hidden.filter(k=>k!=='field:'+clean)});
      setName('');setKind('Text');setChoices('');setDialog(undefined);
    }}>
      <label>Column name <input autoFocus className={inputClass} value={name} maxLength={100}
        placeholder="Template" onChange={e=>setName(e.target.value)}/></label>
      <label>Column type <select className={inputClass} value={kind} onChange={e=>setKind(e.target.value)}>
        {['Text','Number','Checkbox','Dropdown'].map(t=><option key={t}>{t}</option>)}</select></label>
      {kind==='Dropdown'&&<input className={inputClass} aria-label="Choices" placeholder="Comma-separated choices" value={choices} onChange={e=>setChoices(e.target.value)}/>}
      {invalid&&<p role="alert">{kind==='Dropdown'&&!values.length?'Enter choices.':'Choose a different column name.'}</p>}
      <button disabled={!clean||invalid} className={primaryButtonClass}>Add column</button>
    </form>:<div className="grid gap-3 max-h-[60vh] overflow-auto">
      <label><input type="checkbox" checked={layout.frozen??true} onChange={e=>save({frozen:e.target.checked})}/> Freeze first column in expanded view</label>
      {all.map(c=><label key={c.key} className="flex gap-2">
        <input type="checkbox" checked={visible.includes(c)} disabled={visible.length===1&&visible.includes(c)}
          onChange={e=>{
            if(c.key==='date')usePreferences.setState({dates:e.target.checked});
            else save({hidden:e.target.checked?layout.hidden.filter(k=>k!==c.key):[...layout.hidden,c.key]});
          }}/>{c.label}
      </label>)}
      <button className="text-left text-teal" onClick={()=>{
        save({...initial,frozen:true,extra:[...extra]});usePreferences.setState({dates:true});
      }}>Reset column layout</button>
    </div>}
  </Modal>;
  const width=(c:typeof defaults[number])=>layout.widths[c.key]??c.width;
  const header=<tr>
    <th className="border-r border-b border-current/10">#</th>
    {visible.map(c=><th key={c.key} scope="col"
      aria-sort={sort.key===c.key?(sort.descending?'descending':'ascending'):'none'}
      onDragOver={e=>{if(drag)e.preventDefault();}}
      onDrop={e=>{if(drag){e.preventDefault();e.stopPropagation();reorder(c.key);}}}
      className="relative border-r border-b border-current/10 text-left font-medium">
      <button draggable className="block w-full truncate px-2 py-2 text-left hover:bg-teal/10"
        title={c.label+' · Click to sort, drag to move'} onClick={()=>sortBy(c.key)}
        onDragStart={e=>{e.dataTransfer.setData('application/x-ligate-column',c.key);setDrag(c.key);}}
        onDragEnd={()=>setDrag('')}>
        {c.label}{sort.key===c.key&&<span aria-hidden>{sort.descending?' ↓':' ↑'}</span>}
      </button>
      <span role="separator" aria-label={'Resize '+c.label} aria-orientation="vertical"
        className="absolute inset-y-0 right-0 w-1.5 touch-none cursor-col-resize hover:bg-teal/50"
        onPointerDown={e=>{
          e.preventDefault();
          const handle=e.currentTarget, start=e.clientX, size=handle.parentElement!.offsetWidth;
          handle.setPointerCapture(e.pointerId);
          handle.onpointermove=event=>save({widths:{...layout.widths,[c.key]:Math.max(56,Math.min(1200,size+event.clientX-start))}});
          handle.onlostpointercapture=()=>{handle.onpointermove=null;};
        }}/>
    </th>)}
    <th className="border-b border-current/10"><button aria-label="Add column" className="w-full text-lg" onClick={()=>setDialog('add')}>+</button></th>
  </tr>;
  return {visible,header,modal,layout,save,all,manage:()=>setDialog('manage'),clearSort:()=>setSort({key:'',descending:false}),
    total:100+visible.reduce((sum,c)=>sum+width(c),0),
    colgroup:<colgroup><col style={{width:56}}/>{visible.map(c=><col key={c.key} style={{width:width(c)}}/>)}<col style={{width:44}}/></colgroup>};
}

export function FieldCell({type,value,label,change}:{type:string[];value:string;label:string;change:(s:string)=>void}){
  const [kind,...options]=type;
  if(kind==='Checkbox'&&['','true','false'].includes(value))return <input className="mx-3" aria-label={label}
    type="checkbox" checked={value==='true'} onChange={e=>change(String(e.target.checked))}/>;
  if(kind==='Dropdown')return <select className="w-full bg-transparent" aria-label={label} value={value} onChange={e=>change(e.target.value)}>
    <option value=""/>{[...new Set([...options,value])].filter(Boolean).map(v=><option key={v}>{v}</option>)}</select>;
  return <input className="w-full bg-transparent" aria-label={label} type={kind==='Number'&&Number.isFinite(Number(value))?'number':'text'}
    value={value} onChange={e=>change(e.target.value)}/>;
}
