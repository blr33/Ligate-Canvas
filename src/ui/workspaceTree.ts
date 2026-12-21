import {newId} from '../core/sequence';
import type {Folder} from '../state/store';
import type {Disk} from './projectFiles';

export const parentPath=(path:string)=>path.slice(0,Math.max(0,path.lastIndexOf('/')));
export const leaf=(path:string)=>path.slice(path.lastIndexOf('/')+1);
const key=(s:string)=>s.normalize('NFC').toLowerCase();
export function validPath(path:string){
  return typeof path==='string'&&path.split('/').every(name=>name!=='.'&&name!=='..'&&!!name&&
    !/[\\:\x00-\x1f]/.test(name)&&!/[. ]$/.test(name));
}

// Only list a directory inside the chosen workspace. Do not adopt other files,
// descend into another workspace, or search the version archive for live files.
export async function inventory(disk:Disk,known?:Set<string>){
  const directories=new Set<string>();
  const files=new Set<string>();
  async function visit(path:string,depth:number){
    if(depth>100)throw Error('Folder nesting exceeds 100 levels.');
    const entries=await disk.list(path);
    if(path&&entries.some(([name])=>name==='Ligate.project.json'))return;
    if(path)directories.add(path);
    for(const [name,dir] of entries){
      const child=path?path+'/'+name:name;
      if(!validPath(child)||key(child)==='ligate versions')continue;
      if(dir&&known&&!known.has(child))continue;
      if(dir&&['.git','.svn','.hg'].includes(name))continue;
      if(dir)await visit(child,depth+1);
      else if(/\.ligate(note)?$/.test(name))files.add(child);
    }
  }
  await visit('',0);
  return {directories,files};
}

export async function locateRecords(disk:Disk,files:Set<string>,records:{id:string;path:string}[]){
  const paths=new Map<string,string>();
  const missing=new Map<string,string>();
  const used=new Set<string>();
  const expected=new Set<string>();
  for(const {id,path} of records){
    if(typeof id!=='string'||!id||expected.has(id)||!validPath(path)||!(/\.ligate(note)?$/).test(path)
      ||used.has(key(path))||key(path).startsWith('ligate versions/'))throw Error('Invalid or duplicate record path.');
    expected.add(id);used.add(key(path));
    if(files.has(path))paths.set(id,path);
    else missing.set(id,path);
  }
  if(!missing.size)return paths;
  const assigned=new Set(paths.values());
  for(const path of files){
    if(assigned.has(path))continue;
    const text=await disk.read(path);
    if(!text)continue;
    let id:string;
    try{id=JSON.parse(text).id;}catch{continue;}
    if(!missing.has(id))continue;
    if(paths.has(id))throw Error('Multiple copies of '+missing.get(id)+' found. Keep one inside the workspace and reopen.');
    paths.set(id,path);
  }
  for(const [id,path] of missing)if(!paths.has(id))throw Error('Missing '+path+'. Move it back inside this workspace and reopen. No files changed.');
  return paths;
}

// A folder has no sidecar file. Reuse its ID if the path survives or if the
// same records unambiguously identify it after a move. Never infer by title.
export function reconcileFolders(old:Folder[],oldPaths:Map<string,string>,directories:Set<string>,
  records:{id:string;path:string}[],actual:Map<string,string>){
  const known=new Map(old.map(f=>[oldPaths.get(f.id)!,f]));
  const needed=new Set([...known.keys()].filter(path=>directories.has(path)));
  const candidates=new Map<string,Set<string>>();
  for(const {id,path} of records){
    let before=parentPath(path),after=parentPath(actual.get(id)!);
    while(after){
      needed.add(after);
      if(before&&!directories.has(before)&&!known.has(after)){
        const set=candidates.get(before)??new Set<string>();
        set.add(after);candidates.set(before,set);
      }
      before=parentPath(before);after=parentPath(after);
    }
  }
  const moved=new Map<string,Folder>();
  const ambiguous=new Set<string>();
  for(const [from,targets] of candidates){
    const folder=known.get(from);
    const [to]=targets;
    if(!folder||!to||targets.size!==1)continue;
    if(moved.has(to))ambiguous.add(to);
    moved.set(to,folder);
  }
  const folders:Folder[]=[],ids=new Map<string,string>();
  for(const path of [...needed].sort((a,b)=>a.split('/').length-b.split('/').length)){
    const parentId=ids.get(parentPath(path))??null;
    const original=known.get(path);
    const prior=original??(ambiguous.has(path)?undefined:moved.get(path));
    const id=prior?.id??newId('folder');
    ids.set(path,id);
    folders.push({...prior,id,parentId,name:original?.name??leaf(path),...(parentId?{project:undefined}:{})});
  }
  const folderOf:Record<string,string>=Object.create(null);
  for(const [id,path] of actual){
    const folder=ids.get(parentPath(path));
    if(folder)folderOf[id]=folder;
  }
  return {folders,folderOf};
}
