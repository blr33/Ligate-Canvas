import {useState} from 'react';
import {useStore,type Folder} from '../state/store';
import type {Item} from '../core/types';
import Modal,{buttonClass,inputClass,primaryButtonClass} from './Modal';

export type ExplorerAction=
  | {kind:'project'}
  | {kind:'folder';parent:Folder}
  | {kind:'renameFolder';folder:Folder}
  | {kind:'rename'|'move'|'copy';item:Item};

export function ExplorerDialog({action,close,path,choose}:{action:ExplorerAction;close:()=>void;path:string;choose:()=>void}){
  const store=useStore();
  const {kind}=action;
  const file='item' in action?action.item:null;
  const folder='folder' in action?action.folder:null;
  const parent='parent' in action?action.parent:null;
  const original=file?store.folderOf[file.id]??'':folder?.parentId??parent?.id??'';
  const [dest,setDest]=useState(original);
  const [name,setName]=useState(file?file.name+(kind==='copy'?' copy':''):folder?.name??'');
  const value=name.trim();
  const project=kind==='project'||folder?.project;
  const title={project:'New project',folder:'New folder',renameFolder:project?'Rename project':'Rename folder',
    rename:'Rename file',move:'Move to folder',copy:'Copy to folder'}[kind];
  const submit={project:'Create project',folder:'Create folder',renameFolder:'Rename',rename:'Rename',move:'Move',copy:'Create copy'}[kind];
  const nameLabel=kind==='copy'?'Copy name':file?'File name':project?'Project name':'Folder name';
  const existing=file?store.items().some(i=>i.id!==file.id&&(store.folderOf[i.id]??'')===dest&&i.name.toLowerCase()===value.toLowerCase()):
    store.folders.some(f=>f.id!==folder?.id&&(f.parentId??'')===dest&&f.name.toLowerCase()===value.toLowerCase());
  const invalid=/[\x00-\x1f<>:"/\\|?*]|\.$/.test(value)||/^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(value)||
    (!dest&&['ligate versions','ligate.project.json'].includes(value.toLowerCase()));
  const error=invalid?'Choose a name that can be used on disk.':existing&&kind!=='copy'?'This name is already in use.':
    kind==='move'&&dest===original?'Choose a different destination.':'';
  function location(id:string){
    const parts:string[]=[];
    const seen=new Set<string>();
    while(id&&!seen.has(id)){
      seen.add(id);
      const f=store.folders.find(f=>f.id===id);
      if(!f)break;
      parts.unshift(f.name);
      id=f.parentId??'';
    }
    return parts.join(' / ')||'Workspace root';
  }
  return <Modal title={title} onClose={close} footer={<>
    <button className={buttonClass} onClick={close}>Cancel</button>
    <button className={primaryButtonClass} type="submit" form="explorer-action" disabled={!value||!!error}>{submit}</button>
  </>}>
    <form id="explorer-action" className="grid gap-3" onSubmit={e=>{
      e.preventDefault();
      if(!value||error)return;
      switch(action.kind){
        case 'project':store.createFolder(value,null,true);break;
        case 'folder':store.createFolder(value,action.parent.id);break;
        case 'renameFolder':store.renameFolder(action.folder.id,value);break;
        case 'rename':store.renameItem(action.item.id,value);break;
        case 'move':store.moveItem(action.item.id,dest||null);break;
        case 'copy':store.copyItem(action.item.id,value,dest||null);break;
      }
      close();
    }}>
      {kind==='project'&&<p>A project groups files and subfolders inside your workspace.</p>}
      {kind==='move'?<p>{file?.name} · {location(original)}</p>:
        <label>{nameLabel}<input className={inputClass} autoFocus value={name} maxLength={90} onFocus={e=>e.target.select()} onChange={e=>setName(e.target.value)}/></label>}
      {(kind==='move'||kind==='copy')&&<label>Destination<select className={inputClass} value={dest} onChange={e=>setDest(e.target.value)}>
        <option value="">Workspace root</option>
        {store.folders.map(f=><option key={f.id} value={f.id}>{location(f.id)}</option>)}
      </select></label>}
      {kind==='project'&&<div className="rounded bg-current/5 p-3">
        <div className="flex items-center justify-between"><strong>Workspace location</strong>
          <button type="button" className="text-teal hover:underline" onClick={choose}>{path?'Change path':'Choose folder on disk'}</button></div>
        <p className="mt-1 break-all opacity-75">{path||'Browser storage'} / {value||'Project name'}</p>
        {!path&&<p className="mt-1 opacity-65">Choose a folder to save the workspace as files on your computer.</p>}
      </div>}
      {kind==='folder'&&<p>Inside {location(original)}</p>}
      {error&&<p role="status" className="opacity-70">{error}</p>}
    </form>
  </Modal>;
}
