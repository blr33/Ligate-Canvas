// One atomic snapshot. Browser history has its own database and retention policy.
const legacy='ligate.recovery.v1';
async function snapshot(write?:string|null):Promise<string|undefined>{
  return new Promise((resolve,reject)=>{
    const open=indexedDB.open('ligate.workspace',1);
    open.onupgradeneeded=()=>open.result.createObjectStore('recovery');
    open.onerror=()=>reject(open.error);
    open.onsuccess=()=>{
      const db=open.result;
      const tx=db.transaction('recovery',write===undefined?'readonly':'readwrite');
      const table=tx.objectStore('recovery');
      const read=write===undefined?table.get('current'):undefined;
      if(write===null)table.delete('current');
      else if(write!==undefined)table.put(write,'current');
      tx.oncomplete=()=>{db.close();resolve(read?.result);};
      tx.onabort=()=>{db.close();reject(tx.error);};
    };
  });
}
export async function recover(){
  const old=localStorage.getItem(legacy);
  try{
    const stored=await snapshot();
    if(!stored)return old;
    if(old && JSON.parse(old).savedAt>JSON.parse(stored).savedAt)return old;
    return stored;
  }catch{return old;}
}
export async function persist(raw:string|null){
  await snapshot(raw);
  // Keep older clients compatible for small workspaces only.
  try{
    if(raw && raw.length<256000)localStorage.setItem(legacy,raw);
    else localStorage.removeItem(legacy);
  }catch{/* The IndexedDB transaction has already committed. */}
}
