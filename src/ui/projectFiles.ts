import {restoreDocument} from './workspaceAdapter';
import {oligosToCsv} from '../core/oligos';
import {inventory,leaf,locateRecords,parentPath,reconcileFolders} from './workspaceTree';
import {serializeRecord,parseRecord} from '../core/recordFile';
import type { Item } from '../core/types';
import type { Tracked } from '../state/store';
import { readNote } from './noteFile';

export interface Disk {
  name:string;
  stamp?:(path:string)=>Promise<string|null>;
  list:(path:string)=>Promise<[string,boolean][]>;
  read:(path:string)=>Promise<string|null>;
  mkdir:(path:string)=>Promise<void>;
  write:(path:string,text:string,expected:string|null)=>Promise<void>;
  remove:(path:string,expected:string)=>Promise<void>;
  rmdir:(path:string)=>Promise<void>;
}
const manifest='Ligate.project.json';
const safe=(s:string)=>s.replace(/[\x00-\x1f<>:"/\\|?*]/g,'_').slice(0,90).trim().replace(/[. ]+$/,'')
  .replace(/^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i,'_$1$2') || 'Untitled';

export function readRecord(raw:string):Item {
  const item=parseRecord(raw);
  if(item.customFields!==undefined && (!item.customFields || typeof item.customFields!=='object' ||
    Array.isArray(item.customFields)||Object.values(item.customFields).some(v=>typeof v!=='string')))throw Error('Invalid custom fields');
  if(typeof item.id!=='string'||!item.id||typeof item.name!=='string')throw Error('Invalid record');
  if(item.kind==='notebook')return readNote(raw);
  if((item.kind!==undefined && item.kind!=='dna' && item.kind!=='protein')||
    typeof item.seq!=='string'||!Array.isArray(item.features)||!Array.isArray(item.history)||
    (item.kind!=='protein' && !Array.isArray(item.primers)))throw Error('Invalid sequence');
  return item.kind==='protein'?item:restoreDocument(item);
}

type FileName={title:string;leaf:string};
function layout(data:Tracked,existing=new Map<string,FileName>()){
  const paths=new Map<string,string>(),dirs=new Set<string>(),taken=new Set<string>();
  taken.add('ligate versions');
  taken.add('primers.csv');
  taken.add('ligate.project.json');
  function reserve(parent:string,name:string,extension=''){
    const base=(parent?parent+'/':'')+safe(name);
    let path=base+extension;
    for(let i=2;taken.has(path.toLowerCase());i++) path=base+' ('+i+')'+extension;
    taken.add(path.toLowerCase());
    return path;
  }
  const visiting=new Set<string>();
  function folder(id:string|null|undefined):string {
    if(id==null)return '';
    if(paths.has(id))return paths.get(id)!;
    const row=data.folders.find(f=>f.id===id);
    if(!row||visiting.has(id)) throw Error('Invalid folder tree');
    visiting.add(id);
    const path=reserve(folder(row.parentId),row.name);
    taken.add((path+'/Primers.csv').toLowerCase());
    visiting.delete(id);paths.set(id,path);dirs.add(path);
    return path;
  }
  for(const f of data.folders)folder(f.id);
  const items=[...data.documents,...data.proteins,...data.notes];
  const stable=new Map<string,string>();
  for(const item of items){
    const prior=existing.get(item.id);
    if(!prior||prior.title!==item.name)continue;
    const dir=folder(data.folderOf[item.id]);
    const path=(dir?dir+'/':'')+prior.leaf;
    if(taken.has(path.toLowerCase()))throw Error('Name conflict at '+path+'. Rename one file and try again.');
    taken.add(path.toLowerCase());stable.set(item.id,path);
  }
  const records=items.map(item=>({
    id:item.id,path:stable.get(item.id)??reserve(folder(data.folderOf[item.id]),item.name,item.kind==='notebook'?'.ligatenote':'.ligate'),item,
  }));
  return {dirs,records,paths};
}

export function repositoryPath(data:Tracked,id?:string){
  if(!id)return 'Primers.csv';
  const path=layout(data).paths.get(id);
  return path?path+'/Primers.csv':'Unavailable';
}

// The index retains IDs and links. The CSV is a portable spreadsheet view.
function repositories(data:Tracked,paths:Map<string,string>){
  const grouped=new Map<string,Tracked['oligos']>();
  for(const primer of data.oligos){
    const folder=primer.repositoryId?paths.get(primer.repositoryId):'';
    if(folder===undefined)throw Error('A primer repository is missing its project folder.');
    const path=(folder?folder+'/':'')+'Primers.csv';
    const group=grouped.get(path)??[];
    group.push(primer);
    grouped.set(path,group);
  }
  return new Map([...grouped].map(([path,rows])=>[path,oligosToCsv(rows)]));
}

export interface Version {id:string;name:string;at:string;mode:string;token:string}
const versionPath=(token:string)=>{
  if(!/^[0-9a-f-]{36}$/.test(token))throw Error('Invalid version');
  return 'Ligate versions/'+token+'.ligate';
};
export class Project {
  versions:Version[]=[];
  readVersion(v:Version){return this.disk.read(versionPath(v.token));}
  private files=new Map<string,string>();
  private csv=new Map<string,string>();
  private dirs=new Set<string>();
  private ids=new Map<string,string>();
  private names=new Map<string,FileName>();
  private index:string|null=null;
  relocated=0;
  private metadata:Record<string,unknown>={};
  // Unchanged records reuse their existing bytes, including older file layouts.
  private encoded=new WeakMap<Item,string>();
  private encode(item:Item){
    const cached=this.encoded.get(item);
    if(cached!==undefined)return cached;
    const text=serializeRecord(item);
    this.encoded.set(item,text);
    return text;
  }
  constructor(readonly disk:Disk){}
  snapshotOn(disk:Disk){
    const snapshot=new Project(disk);
    snapshot.metadata={...this.metadata};
    snapshot.versions=this.versions.slice();
    return snapshot;
  }
  private directories=new Map<string,string>();
  pathFor(id:string){return this.ids.get(id)??this.directories.get(id);}
  private stamps=new Map<string,string|null>();
  private backups=new Map<string,string>();
  async externalChange(full=false){
    for(const [path,expected] of new Map<string,string|null>([[manifest,this.index],...this.files,...this.csv])){
      const stamp=await this.disk.stamp?.(path);
      if(!full && stamp!=null && this.stamps.get(path)===stamp)continue;
      if(await this.disk.read(path)!==expected)return path;
      if(stamp!==undefined)this.stamps.set(path,stamp);
    }
    return null;
  }
  async open(review?:(conflict:import('./CsvReview').Conflict)=>Promise<Tracked['oligos']|null>):Promise<Tracked|null>{
    const raw=await this.disk.read(manifest);
    if(raw===null){
      const entries=await this.disk.list('');
      if(entries.some(([name])=>!['.DS_Store','Thumbs.db','desktop.ini'].includes(name)))
        throw Error('Choose an empty folder for a new workspace, or the directory containing Ligate.project.json to reopen one. No files changed.');
      return null;
    }
    const m=JSON.parse(raw);
    if(m.version!==1||(m.format!==undefined&&m.format!=='ligate.workspace'))throw Error('Unsupported workspace format. No files changed.');
    this.metadata=Object.fromEntries(Object.entries(m).filter(([key])=>!['format','version','records','folders','folderOf','oligos','alignments','versions'].includes(key)));
    if(![m.records,m.folders,m.oligos,m.alignments].every(Array.isArray)||!m.folderOf)throw Error('Invalid project');
    if(Array.isArray(m.versions))this.versions=m.versions.filter((v:Version)=>v&&[v.id,v.name,v.at,v.mode,v.token].every(x=>typeof x==='string'));
    const data:Tracked={documents:[],proteins:[],notes:[],folders:m.folders,folderOf:m.folderOf,oligos:m.oligos,alignments:m.alignments};
    const original=layout(data);
    // Avoid scanning unrelated subdirectories unless a record needs locating.
    let tree=await inventory(this.disk,original.dirs);
    if(m.records.some((record:{path:string})=>!tree.files.has(record.path)))
      tree=await inventory(this.disk);
    const actual=await locateRecords(this.disk,tree.files,m.records);
    const recovered=reconcileFolders(data.folders,original.paths,tree.directories,m.records,actual);
    data.folders=recovered.folders;data.folderOf=recovered.folderOf;
    for(const project of data.folders){
      if(project.primerFolderId&&!data.folders.some(f=>f.id===project.primerFolderId))
        throw Error('Missing primer directory for '+project.name+'. Restore the folder and reopen this workspace.');
    }
    for(const {id,path:previous} of m.records){
      const path=actual.get(id)!;
      if(path!==previous)this.relocated++;
      const text=await this.disk.read(path);
      if(text===null) throw Error('Missing '+path);
      const item=readRecord(text);
      if(item.id!==id||this.ids.has(id)||this.files.has(path))throw Error('Conflicting record '+path);
      if(item.kind==='notebook')data.notes.push(item);
      else if(item.kind==='protein')data.proteins.push(item);
      else data.documents.push(item);
      this.names.set(id,{title:item.name,leaf:leaf(path)});
      this.encoded.set(item,text);this.files.set(path,text);this.ids.set(id,path);
    }
    const plan=layout(data,this.names);
    if(plan.records.some(r=>this.ids.get(r.id)!==r.path))throw Error('The project index and record names differ. No files changed.');
    if([...plan.dirs].some(dir=>!tree.directories.has(dir)))throw Error('A folder name is incompatible. No files changed.');
    for(const [path,text] of repositories(data,plan.paths)){
      const existing=await this.disk.read(path);
      if(existing===text)this.csv.set(path,text);
      else if(existing!==null){
        if(!review)throw Error('External CSV at '+path+'. Review changes before opening.');
        const current=data.oligos.filter(p=>repositoryPath(data,p.repositoryId)===path);
        const added=await review({path,raw:existing,current});
        if(!added)throw new DOMException('Cancelled','AbortError');
        data.oligos.push(...added.map(p=>({...p,repositoryId:current[0]?.repositoryId})));
        this.csv.set(path,existing);
        this.backups.set(path,existing);
      }
    }
    this.dirs=plan.dirs;this.directories=plan.paths;
    this.index=raw;
    return data;
  }
  async save(data:Tracked,manual:string|null=null){
    const {dirs,records,paths}=layout(data,this.names);
    const csv=repositories(data,paths);
    for(const path of new Set([...csv.keys(),...this.csv.keys()])){
      if(csv.get(path)===this.csv.get(path))continue;
      if(await this.disk.read(path)!==(this.csv.get(path)??null))
        throw Error('CSV already exists or changed outside Ligate: '+path+'. Save a copy before continuing.');
    }
    if(await this.disk.read(manifest)!==this.index)throw Error('Project changed on disk. Reopen before saving.');
    const versions=[...this.versions];
    const at=new Date().toISOString();
    const latest=new Map(versions.map(v=>[v.id,v]));
    const contents=new Map(records.map(r=>[r.path,this.encode(r.item)]));
    const snapshots=new Map<string,string>();
    for(const {id,path,item} of records){
      const oldPath=this.ids.get(id);
      const before=oldPath?this.files.get(oldPath):null;
      const text=contents.get(path)!;
      const last=latest.get(id);
      if(last&&text===before&&manual!==id)continue;
      // An explicit save is a history event even when the bytes are identical.
      const reuse=last&&text===before&&await this.readVersion(last)===text;
      const token=reuse?last.token:crypto.randomUUID();
      if(!reuse)snapshots.set(token,text);
      versions.push({id,name:item.name,mode:manual===id?'Save':'Autosave',at,token});
    }
    const index=JSON.stringify({format:'ligate.workspace',version:1,...this.metadata,folders:data.folders,
      folderOf:data.folderOf,records:records.map(({id,path})=>({id,path})),oligos:data.oligos,
      alignments:data.alignments,versions},null,2)+'\n';
    // Check for external edits before writing any snapshot or moved copy.
    for(const {id,path} of records){
      const old=this.ids.get(id);
      if(old&&(old!==path||this.files.get(old)!==contents.get(path))&&await this.disk.read(old)!==this.files.get(old))
        throw Error('File already exists or changed outside Ligate: '+old);
    }
    // Refuse to merge a new managed directory with an existing unrelated one.
    const listings=new Map<string,Set<string>>();
    for(const dir of dirs){
      if(this.dirs.has(dir))continue;
      const parent=parentPath(dir);
      if(parent&&!this.dirs.has(parent))continue;
      if(!listings.has(parent))listings.set(parent,new Set((await this.disk.list(parent)).map(([name])=>name.toLowerCase())));
      if(listings.get(parent)!.has(leaf(dir).toLowerCase()))
        throw Error('A folder or file already exists at '+dir+'. Choose another name.');
    }
    for(const {path} of records){
      if(!this.files.has(path)&&await this.disk.read(path)!==null)
        throw Error('A file already exists at '+path+'. Choose another name.');
    }
    for(const [path,raw] of this.backups){
      const dir='CSV backup '+new Date().toISOString().replace(/:/g,'-')+' '+crypto.randomUUID().slice(0,8);
      await this.disk.mkdir(dir);
      await this.disk.write(dir+'/Primers.csv',raw,null);
      this.backups.delete(path);
    }
    if(snapshots.size)await this.disk.mkdir('Ligate versions');
    for(const [token,text] of snapshots)await this.disk.write(versionPath(token),text,null);
    for(const dir of dirs)if(!this.dirs.has(dir))await this.disk.mkdir(dir);
    for(const [path,text] of contents){
      const old=this.files.get(path)??null;
      if(old===text)continue;
      await this.disk.write(path,text,old);
      this.files.set(path,text);this.stamps.delete(path);
    }
    for(const [path,text] of csv){
      if(this.csv.get(path)===text)continue;
      await this.disk.write(path,text,this.csv.get(path)??null);
      this.csv.set(path,text);this.stamps.delete(path);
    }
    if(index!==this.index)await this.disk.write(manifest,index,this.index);
    if(index!==this.index)this.stamps.delete(manifest);
    this.index=index;this.versions=versions;
    // A move is complete only after both the new copy and index are durable.
    for(const {id,path,item} of records){
      this.names.set(id,{title:item.name,leaf:leaf(path)});
      const previous=this.ids.get(id);
      if(previous && !contents.has(previous) && this.files.has(previous)){
        await this.disk.remove(previous,this.files.get(previous)!);
        this.files.delete(previous);
      }
      this.ids.set(id,path);
    }
    for(const [path,old] of this.csv)if(!csv.has(path)){
      await this.disk.remove(path,old);
      this.csv.delete(path);
    }
    for(const dir of [...this.dirs].reverse()) if(!dirs.has(dir))await this.disk.rmdir(dir);
    this.dirs=dirs;this.directories=paths;
  }
}

type Picker = (options:{mode:'readwrite'})=>Promise<FileSystemDirectoryHandle>;
type Invoke = <T>(cmd:string,args?:Record<string,unknown>)=>Promise<T>;
export async function chooseDisk():Promise<Disk|null> {
  const host=window as Window & {showDirectoryPicker?:Picker;__TAURI_INTERNALS__?:{invoke:Invoke}};
  const invoke=host.__TAURI_INTERNALS__?.invoke;
  if(invoke){
    const name=await invoke<string|null>('choose_project');
    if(!name)return null;
    const op=<T,>(action:string,path:string,text?:string,expected?:string|null)=>invoke<T>('project_file',{root:name,action,path,text,expected});
    return {name,stamp:path=>op<string|null>('stamp',path),list:path=>invoke<[string,boolean][]>('project_entries',{root:name,path}),read:p=>op('read',p),mkdir:p=>op('mkdir',p),write:(p,t,e)=>op('write',p,t,e),
      remove:(p,e)=>op('remove',p,undefined,e),rmdir:p=>op('rmdir',p)};
  }
  if(!host.showDirectoryPicker)throw Error('Folder access requires desktop Chrome, Edge or the Ligate desktop app.');
  const root=await host.showDirectoryPicker({mode:'readwrite'});
  async function directory(parts:string[],create=false){
    let dir=root;
    for(const part of parts)dir=await dir.getDirectoryHandle(part,{create});
    return dir;
  }
  async function parent(path:string){
    const parts=path.split('/');
    const name=parts.pop()!;
    return {dir:await directory(parts),name};
  }
  async function read(path:string){
    try{
      const {dir,name}=await parent(path);
      return await (await (await dir.getFileHandle(name)).getFile()).text();
    }catch(e){if(e instanceof DOMException&&e.name==='NotFoundError')return null;throw e;}
  }
  return {name:root.name,read,
    async stamp(path){
      const {dir,name}=await parent(path);
      const handle=await dir.getFileHandle(name);
      if(!handle.getFile)return null;
      const file=await handle.getFile();
      return file.lastModified===undefined?null:file.lastModified+'-'+file.size;
    },
    async list(path){
      const dir=await directory(path?path.split('/'):[]);
      const entries:[string,boolean][]=[];
      for await(const entry of (dir as FileSystemDirectoryHandle & {values():AsyncIterable<FileSystemHandle>}).values())
        entries.push([entry.name,entry.kind==='directory']);
      return entries;
    },
    async mkdir(path){await directory(path.split('/'),true);},
    async write(path,text,expected){
      if(await read(path)!==expected)throw Error('File already exists or changed outside Ligate: '+path);
      const {dir,name}=await parent(path);
      const file=await dir.getFileHandle(name,{create:true});
      const stream=await file.createWritable();
      try{await stream.write(text);await stream.close();}catch(e){await stream.abort().catch(()=>{});throw e;}
    },
    async remove(path,expected){
      if(await read(path)!==expected)throw Error('Original file changed. Both copies retained.');
      const {dir,name}=await parent(path);
      await dir.removeEntry(name);
    },
    async rmdir(path){
      const {dir,name}=await parent(path);
      try{await dir.removeEntry(name);}catch(e){
        if(!(e instanceof DOMException && ['InvalidModificationError','NotFoundError'].includes(e.name)))throw e;
      }
    },
  };
}
