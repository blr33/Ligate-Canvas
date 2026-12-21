import {useRef,useState} from 'react';
import type {NoteBlock} from '../core/types';

type ImageBlock=Extract<NoteBlock,{kind:'image'}>;
export function readImage(file:File,id:string):Promise<ImageBlock>{
  return new Promise((resolve,reject)=>{
    if(!/^image\/(png|jpeg|webp|gif)$/.test(file.type)){
      reject(new Error('Choose a PNG, JPEG, GIF or WebP image.'));
      return;
    }
    const reader=new FileReader();
    reader.onerror=()=>reject(new Error('Could not read image.'));
    reader.onload=()=>{
      const src=String(reader.result);
      const image=new Image();
      image.onerror=()=>reject(new Error('Could not open this image.'));
      image.onload=()=>resolve({kind:'image',id,src,caption:file.name||'Pasted image',
        width:Math.max(1,Math.round(Math.min(image.width,560,260*image.width/image.height)))});
      image.src=src;
    };
    reader.readAsDataURL(file);
  });
}

// Limit the display size only. Preserve the original bytes and aspect ratio.
export function NoteImage({block,onChange}:{block:ImageBlock;onChange:(next:ImageBlock)=>void}){
  const image=useRef<HTMLImageElement>(null);
  const drag=useRef<{x:number;width:number}|null>(null);
  const [preview,setPreview]=useState<number>();
  const width=preview??block.width;
  function clamp(size:number){
    const available=image.current?.closest('figure')?.clientWidth||1200;
    return Math.min(available,Math.max(48,Math.round(size)));
  }
  return <figure>
    <div className="group/image relative w-fit max-w-full">
      <img ref={image} className="block max-w-full" draggable={false}
        style={width?{width,height:'auto'}:{maxHeight:384}} src={block.src} alt={block.caption}/>
      <button type="button" className="absolute -right-2 -bottom-2 grid size-6 touch-none cursor-nwse-resize place-items-center rounded border border-white bg-navy text-white opacity-0 shadow group-hover/image:opacity-100 focus:opacity-100"
        aria-label="Resize image" data-hint="Resize image · Drag or use arrow keys"
        onPointerDown={e=>{
          if(e.button!==0)return;
          e.currentTarget.setPointerCapture(e.pointerId);
          drag.current={x:e.clientX,width:image.current!.clientWidth};
        }}
        onPointerMove={e=>{
          if(drag.current)setPreview(clamp(drag.current.width+e.clientX-drag.current.x));
        }}
        onLostPointerCapture={()=>{drag.current=null;setPreview(undefined);}}
        onPointerUp={e=>{
          if(drag.current&&e.clientX!==drag.current.x)
            onChange({...block,width:clamp(drag.current.width+e.clientX-drag.current.x)});
          drag.current=null;setPreview(undefined);
        }}
        onKeyDown={e=>{
          if(!['ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(e.key))return;
          e.preventDefault();e.stopPropagation();
          const sign=e.key==='ArrowLeft'||e.key==='ArrowDown'?-1:1;
          onChange({...block,width:clamp(image.current!.clientWidth+sign*(e.shiftKey?40:8))});
        }}>
        <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden stroke="currentColor" fill="none" strokeWidth="1.6"><path d="M3 9V3h6M3 3l10 10M7 13h6V7"/></svg>
      </button>
      {preview&&<span className="pointer-events-none absolute bottom-2 left-2 rounded bg-navy px-2 py-1 text-xs text-white">{preview} px</span>}
    </div>
    <figcaption><input className="mt-2 w-full bg-transparent py-1 text-xs opacity-75 outline-none focus:opacity-100"
      aria-label="Image caption" placeholder="Add a caption" value={block.caption}
      onChange={e=>onChange({...block,caption:e.target.value})}/></figcaption>
  </figure>;
}
