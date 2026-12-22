import {useEffect,useState} from 'react';
import {useStore,type Tracked} from '../state/store';
import {readRecord,type Project,type Version} from './projectFiles';

let project:Project|null=null;
export function currentProject(){return project;}
const changed='ligate-versions';
export function archiveChanged(target:Project|null){
  project=target;
  window.dispatchEvent(new Event(changed));
}
export function manualSave(){window.dispatchEvent(new Event('ligate-save'));}

async function database(){
  return new Promise<IDBDatabase>((resolve,reject)=>{
    const request=indexedDB.open('ligate-versions',1);
    request.onupgradeneeded=()=>request.result.createObjectStore('records');
    request.onerror=()=>reject(request.error);
    request.onsuccess=()=>resolve(request.result);
  });
}

let previous=new Map<string,string>();
let previousKeys=new Map<string,string[]>();
export function rememberLocal(data:Tracked){
  previous=new Map([...data.documents,...data.proteins,...data.notes].map(item=>[item.id,JSON.stringify(item)]));
}
export async function archiveLocal(data:Tracked,manual:string|null){
  const db=await database();
  const tx=db.transaction('records','readwrite');
  const next=new Map<string,string>();
  const keys=new Map(previousKeys);
  const at=new Date().toISOString();
  for(const item of [...data.documents,...data.proteins,...data.notes]){
    const raw=JSON.stringify(item);
    next.set(item.id,raw);
    if(raw===previous.get(item.id)&&manual!==item.id)continue;
    const key=[item.id,at,crypto.randomUUID(),manual===item.id?'Save':'Autosave',item.name];
    const reuse=raw===previous.get(item.id)?keys.get(item.id):undefined;
    tx.objectStore('records').add(reuse??raw,key);
    if(!reuse)keys.set(item.id,key);
  }
  db.close();
  await new Promise<void>((resolve,reject)=>{
    tx.oncomplete=()=>resolve();
    tx.onabort=()=>reject(tx.error);
  });
  previous=next;previousKeys=keys;
}
async function localRequest<T>(request:(store:IDBObjectStore)=>IDBRequest<T>){
  const db=await database();
  const result=request(db.transaction('records').objectStore('records'));
  db.close();
  return new Promise<T>((resolve,reject)=>{
    result.onsuccess=()=>resolve(result.result);
    result.onerror=()=>reject(result.error);
  });
}
async function list(id:string):Promise<Version[]>{
  if(project)return project.versions.filter(v=>v.id===id);
  const keys=await localRequest(store=>store.getAllKeys(IDBKeyRange.bound([id],[id,[]])));
  return keys.map(key=>{
    const [,at,token,mode,name]=key as string[];
    return {id,at:at!,token:token!,mode:mode!,name:name!};
  });
}

export function Versions({id,close}:{id:string;close?:()=>void}){
  const [rows,setRows]=useState<Version[]>([]);
  const [error,setError]=useState('');
  useEffect(()=>{
    let request=0;
    const refresh=()=>{
      const current=++request;
      list(id).then(result=>{if(current===request)setRows(result.slice().reverse());})
        .catch(()=>setError('Version history is unavailable.'));
    };
    refresh();
    window.addEventListener(changed,refresh);
    return ()=>{request++;window.removeEventListener(changed,refresh);};
  },[id]);
  const [baseline,pin]=useState<{item:ReturnType<typeof readRecord>;at:string}>();
  useEffect(()=>{pin(undefined);compare(undefined);},[id]);
  const [comparison,compare]=useState<{id:string;rows:[string,string,string][];at:string}>();
  async function open(v:Version,diff:boolean|'pin'=false){
    try{
      const source=project;
      const value=source?await source.readVersion(v):await localRequest<string|string[]>(s=>s.get([id,v.at,v.token,v.mode,v.name]));
      const raw=Array.isArray(value)?await localRequest<string>(s=>s.get(value)):value;
      if(!raw || source!==project)throw Error();
      const item=readRecord(raw);
      if(item.id!==id)throw Error();
      if(diff==='pin'){pin({item,at:v.at});compare(undefined);return;}
      if(diff){
        const now=baseline?.item??useStore.getState().items().find(i=>i.id===id);
        if(!now)throw Error();
        const a=Object.entries(item), b=new Map<string,unknown>(Object.entries(now));
        const old=new Map<string,unknown>(a);
        const rows:[string,string,string][]=[];
        for(const key of new Set([...old.keys(),...b.keys()])){
          const before=JSON.stringify(old.get(key)),after=JSON.stringify(b.get(key));
          if(before===after)continue;
          if(['features','primers','customFields','blocks'].includes(key)){
            const index=(value:unknown)=>new Map<string,unknown>(Array.isArray(value)
              ?value.map((r,i)=>[String(r.id??i),r] as [string,unknown]):Object.entries(value??{}));
            const left=index(old.get(key)),right=index(b.get(key));
            for(const id of new Set([...left.keys(),...right.keys()])){
              const l=left.get(id),r=right.get(id);
              if(JSON.stringify(l)===JSON.stringify(r))continue;
              const name=(r as {name?:string})?.name??(l as {name?:string})?.name??id;
              const values=(v:unknown):Record<string,unknown>=>v&&typeof v==='object'?v as Record<string,unknown>:{value:v};
              const x=values(l),y=values(r);
              for(const field of new Set([...Object.keys(x),...Object.keys(y)])){
                if(JSON.stringify(x[field])!==JSON.stringify(y[field]))rows.push([key+' · '+name+' · '+field,
                  JSON.stringify(x[field])?.slice(0,500)??'—',JSON.stringify(y[field])?.slice(0,500)??'—']);
              }
            }
          }else if(key==='seq'&&item.kind!=='notebook'&&now.kind!=='notebook'){
            let k=0;while(k<item.seq.length&&item.seq[k]===now.seq[k])k++;
            rows.push(['Sequence · first change at '+(k+1),item.seq.length+' · '+item.seq.slice(k,k+32),now.seq.length+' · '+now.seq.slice(k,k+32)]);
          }else{
            function summary(v:unknown){
              if(v==null)return '—';
              if(Array.isArray(v))return v.length+' items · '+v.map(x=>x.name??x.text??x.caption??x.kind??x.id??String(x)).join(', ').slice(0,160);
              return typeof v==='object'?'Changed metadata':String(v).slice(0,160);
            }
            const l=summary(old.get(key)),r=summary(b.get(key));
            rows.push([key,l,r===l?r+' (content changed)':r]);
          }
        }
        compare({id,rows,at:v.at});return;
      }
      useStore.getState().copyItem(id,item.name+' restored',undefined,item);
      close?.();
    }catch{setError('Could not open this version. The current record is unchanged.');}
  }
  return <section className="border-b border-current/10 p-3">
    <h3 className="font-semibold">Saved versions</h3>
    <p className="my-1 text-[11px] opacity-65">{project?project.disk.name+' / Ligate versions':'Local browser storage'} · Opens as a separate copy</p>
    {error && <p role="alert">{error}</p>}
    {!rows.length && <p className="py-2 opacity-65">No saved versions yet.</p>}
    {comparison?.id===id&&<div className="version-diff">
      <button className="float-right" aria-label="Close comparison" onClick={()=>compare(undefined)}>×</button>
      <strong>{new Date(comparison.at).toLocaleString()} vs {baseline?new Date(baseline.at).toLocaleString():'current'}</strong>
      {!comparison.rows.length?' · No changes':<table><thead><tr><th>Field</th><th>Saved</th><th>{baseline?'Pinned':'Current'}</th></tr></thead>
        <tbody>{comparison.rows.map(([field,old,now],i)=><tr key={i}><th>{field}</th><td>{old}</td><td>{now}</td></tr>)}</tbody></table>}
    </div>}
    {baseline&&<button className="my-2 underline" onClick={()=>{pin(undefined);compare(undefined);}}>Clear pinned version · {new Date(baseline.at).toLocaleString()}</button>}
    <ol className="max-h-[38vh] overflow-auto">{rows.filter(v=>v.id===id).map(v=>
      <li key={v.at+v.token} className="flex items-center gap-2 border-t border-current/10 py-2">
        <div className="min-w-0 flex-1"><div>{v.mode} · {new Date(v.at).toLocaleString()}</div>
          <div className="truncate opacity-60">{v.name}</div></div>
        <button title="Pin as comparison target" onClick={()=>void open(v,'pin')}>Pin</button>
        <button onClick={()=>void open(v,true)}>Compare</button>
        <button className="text-teal hover:underline" onClick={()=>void open(v)}>Open copy</button>
      </li>)}</ol>
  </section>;
}
