import {strToU8,zipSync} from 'fflate';
import {useStore,trackedOf,type Tracked} from '../state/store';
import {Project,type Disk} from './projectFiles';
import {currentProject} from './Versions';
import {invoke} from '@tauri-apps/api/core';

export function saveBlob(blob:Blob,name:string){
  const link=document.createElement('a');
  link.href=URL.createObjectURL(blob);
  link.download=name.replace(/[\\/:*?"<>|]/g,'_');
  link.click();
  setTimeout(()=>URL.revokeObjectURL(link.href),30000);
}

// Use the normal writer to preserve collision handling and stable IDs. Never
// enumerate arbitrary files from a user's workspace or include their .git data.
export async function portableZip(data:Tracked,source:Project|null){
  const files=new Map<string,string>();
  const memory:Disk={name:'Snapshot',list:async()=>[],read:async p=>files.get(p)??null,
    write:async(p,t)=>{files.set(p,t);},mkdir:async p=>{files.set(p+'/','');},
    remove:async()=>{},rmdir:async()=>{}};
  const snapshot=source?.snapshotOn(memory)??new Project(memory);
  if(source){
    for(const v of snapshot.versions){
      const path='Ligate versions/'+v.token+'.ligate';
      if(files.has(path))continue;
      const raw=await source.readVersion(v);
      if(raw===null)throw Error('A saved version is missing. No archive created.');
      files.set(path,raw);
    }
  }
  await snapshot.save(data);
  return zipSync(Object.fromEntries([...files].map(([p,t])=>[p,strToU8(t)])),{level:4});
}
export async function archiveWorkspace(){
  const store=useStore.getState();
  try{
    const project=currentProject();
    const bytes=await portableZip(trackedOf(store),project);
    saveBlob(new Blob([new Uint8Array(bytes)],{type:'application/zip'}),'Canvas-'+new Date().toISOString().slice(0,10)+'.zip');
    store.say(project?'Workspace ZIP with saved versions':'Workspace ZIP · current records only');
  }catch(e){store.say(String(e));}
}
export async function copyPath(id:string){
  const project=currentProject(),store=useStore.getState();
  const path=project?.pathFor(id);
  if(!path||!project){store.say('Save to a workspace folder first.');return;}
  try{
    const root=project.disk.name;
    await navigator.clipboard.writeText(root.includes('\\')?root+'\\'+path.replaceAll('/','\\'):root+'/'+path);
    store.say('Path copied');
  }catch{store.say('Clipboard access unavailable');}
}
export async function revealOnDisk(id:string){
  const project=currentProject(),path=project?.pathFor(id);
  if(!project||!path){useStore.getState().say('Save to a workspace folder first.');return;}
  try{await invoke('reveal_record',{root:project.disk.name,path});}
  catch{useStore.getState().say('Could not reveal this path.');}
}
