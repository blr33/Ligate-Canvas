import {useState} from 'react';
import {featureColor,type DnaSequence,type Feature,type Strand} from '../core/types';
import {useStore} from '../state/store';
import Modal,{buttonClass,inputClass,primaryButtonClass} from './Modal';

export function EditAnnotation({doc,feature,onClose}:{doc:DnaSequence;feature:Feature;onClose:()=>void}){
  const [name,setName]=useState(feature.name);
  const [type,setType]=useState(feature.type);
  const [first,setFirst]=useState(String(feature.start+1));
  const [last,setLast]=useState(String(feature.end>doc.seq.length?feature.end-doc.seq.length:feature.end));
  const [strand,setStrand]=useState(feature.strand);
  const [color,setColor]=useState(feature.color);
  const start=Number(first)-1,end=Number(last),n=doc.seq.length;
  const error=!name.trim() || !type.trim() ? 'Enter a name and type.'
    : !Number.isInteger(start)||!Number.isInteger(end)||start<0||start>=n||end<1||end>n
      ? 'Use whole numbers from 1 to '+n+'.'
      : start>=end && doc.topology!=='circular' ? 'Start must be at or before End.' : '';
  function save(){
    if(error)return;
    const next={...feature,name:name.trim(),type:type.trim(),start,end:start>=end?end+n:end,strand,wraps:start>=end};
    if(color)next.color=color;
    else delete next.color;
    useStore.getState().update(doc.id,d=>({...d,features:d.features.map(f=>f.id===next.id?next:f)}));
    onClose();
  }
  const types=new Set(['CDS','gene','promoter','terminator','rep_origin','RBS','primer_bind','protein_bind','misc_feature',...doc.features.map(f=>f.type)]);
  return <Modal title="Edit annotation" onClose={onClose} footer={<>
    <button className={buttonClass} onClick={onClose}>Cancel</button>
    <button className={primaryButtonClass} disabled={!!error} onClick={save}>Save annotation</button>
  </>}>
    <div className="grid grid-cols-2 gap-3">
      <label>Name<input autoFocus className={inputClass} value={name} onChange={e=>setName(e.target.value)}/></label>
      <label>Type<input className={inputClass} list="feature-types" value={type} onChange={e=>setType(e.target.value)}/></label>
      <datalist id="feature-types">{[...types].map(t=><option key={t} value={t}/>)}</datalist>
      <label>Start<input className={inputClass} type="number" min={1} max={n} value={first} onChange={e=>setFirst(e.target.value)}/></label>
      <label>End<input className={inputClass} type="number" min={1} max={n} value={last} onChange={e=>setLast(e.target.value)}/></label>
      <label>Direction<select className={inputClass} value={strand} onChange={e=>setStrand(Number(e.target.value) as Strand)}>
        <option value={1}>Forward →</option><option value={-1}>Reverse ←</option>
      </select></label>
      <div>Color<div className="flex items-center gap-2">
        <input type="color" aria-label="Annotation color" value={color??featureColor({...feature,type,color:undefined})} onChange={e=>setColor(e.target.value)}/>
        <button className="text-xs underline" onClick={()=>setColor(undefined)}>Use type color</button>
      </div></div>
    </div>
    <p className="mt-3 opacity-70" role="status">{error || (start>=end?'Spans the circular origin. ':'')+((end-start+n-1)%n+1)+' bp · Both endpoints included'}</p>
  </Modal>;
}
