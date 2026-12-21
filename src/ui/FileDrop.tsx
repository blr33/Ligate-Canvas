import {useRef,useState} from 'react';

export function FileDrop({accept,formats,load,compact=false,folders=false}:{folders?:boolean;accept:string;formats:string;load:(files:File[])=>Promise<void>;compact?:boolean}){
  const [error,setError]=useState('');
  const input=useRef<HTMLInputElement>(null);
  const [over,setOver]=useState(false);
  const [busy,setBusy]=useState(false);
  async function receive(files:File[]){
    if(!files.length||busy)return;
    setError('');setBusy(true);
    try{await load(files);}finally{setBusy(false);}
  }
  return <>
    <input ref={input} type="file" multiple accept={accept} className="hidden"
      onChange={e=>{void receive(Array.from(e.target.files??[]));e.target.value='';}}/>
    <button type="button" data-file-drop className={'mb-3 flex w-full flex-col items-center gap-1.5 rounded-lg border border-dashed transition-colors '+(compact?'py-3 ':'py-7 ')+(over?'border-teal bg-teal/15':'border-current/25 bg-slate-400/5 hover:border-teal hover:bg-teal/5')}
      onDragOver={e=>{e.preventDefault();e.stopPropagation();e.dataTransfer.dropEffect='copy';setOver(true);}}
      onDragLeave={()=>setOver(false)}
      onDrop={e=>{e.preventDefault();e.stopPropagation();setOver(false);if(folders)void droppedFiles(e.dataTransfer).then(receive).catch(()=>setError('Could not read this folder. Use Choose an extracted folder.'));
        else void receive(Array.from(e.dataTransfer.files));}}
      onClick={()=>input.current?.click()} aria-busy={busy}>
      {!compact && <svg className="pointer-events-none mb-1 text-teal" width="30" height="30" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
        <path d="M12 16V3m-5 5 5-5 5 5M3 14v5q0 2 2 2h14q2 0 2-2v-5"/>
      </svg>}
      <span className="pointer-events-none text-sm">{busy?'Reading files…':<>Drop files here or <span className="font-medium text-blue-700 underline dark:text-sky-300">browse files</span></>}</span>
      <span className="pointer-events-none opacity-60">{formats}</span>
    </button>
    {error&&<p role="alert">{error}</p>}
  </>;
}

// Read all directory batches. Chromium can return only 100 entries per read.
export async function droppedFiles(data:DataTransfer):Promise<File[]>{
  const entries=Array.from(data.items,i=>i.webkitGetAsEntry?.());
  if(!entries.some(e=>e?.isDirectory))return Array.from(data.files);
  const files:File[]=[];
  async function visit(entry:FileSystemEntry){
    if(entry.isFile){
      const file=await new Promise<File>((resolve,reject)=>(entry as FileSystemFileEntry).file(resolve,reject));
      Object.defineProperty(file,'webkitRelativePath',{value:entry.fullPath.replace(/^\//,'')});
      files.push(file);
    }else if(entry.isDirectory){
      const reader=(entry as FileSystemDirectoryEntry).createReader();
      for(;;){
        const children=await new Promise<FileSystemEntry[]>((resolve,reject)=>reader.readEntries(resolve,reject));
        if(!children.length)break;
        for(const child of children)await visit(child);
      }
    }
  }
  for(const entry of entries)if(entry)await visit(entry);
  return files;
}
