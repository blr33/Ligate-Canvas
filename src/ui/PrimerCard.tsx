import {PrimerLocation} from './RepositoryContext';
import {useEffect,useLayoutEffect,useRef,useState} from 'react';
import type {DnaSequence} from '../core/types';
import {formatBases} from './geometry';

const marker='[data-site-start]';
type Target={node:SVGElement;pinned:boolean};

export function PrimerCard({doc,open}:{doc:DnaSequence;open:(id:string)=>void}){
  const [target,setTarget]=useState<Target|null>(null);
  const card=useRef<HTMLDivElement>(null);
  const [pos,setPos]=useState({top:0,left:0,tip:0,above:true});
  const attrs=target?.node.dataset;
  const primer=doc.primers.find(p=>p.id===(attrs?.primerId??attrs?.attachedPrimer));

  useEffect(()=>{
    function find(e:Event){
      return e.target instanceof Element?e.target.closest<SVGElement>(marker):null;
    }
    function hover(e:PointerEvent){
      if(e.buttons||e.pointerType==='touch')return;
      const node=find(e);
      setTarget(old=>old?.pinned||old?.node===node?old:node?{node,pinned:false}:null);
    }
    function down(e:PointerEvent){
      if(!card.current?.contains(e.target as Node))setTarget(null);
    }
    function click(e:MouseEvent){
      const node=find(e);
      if(node)setTarget({node,pinned:true});
    }
    function dismiss(){setTarget(null);}
    function key(e:KeyboardEvent){if(e.key==='Escape')dismiss();}
    function navigation(e:KeyboardEvent){if(['PageUp','PageDown','Home','End'].includes(e.key))dismiss();}
    function leave(e:PointerEvent){if(!e.relatedTarget)setTarget(old=>old?.pinned?old:null);}
    document.addEventListener('pointerover',hover);
    document.addEventListener('pointerout',leave);
    document.addEventListener('pointerdown',down,true);
    document.addEventListener('click',click,true);
    document.addEventListener('keydown',key);
    document.addEventListener('wheel',dismiss,true);
    document.addEventListener('keydown',navigation);
    window.addEventListener('resize',dismiss);
    return ()=>{
      document.removeEventListener('pointerover',hover);
      document.removeEventListener('pointerout',leave);
      document.removeEventListener('pointerdown',down,true);
      document.removeEventListener('click',click,true);
      document.removeEventListener('keydown',key);
      document.removeEventListener('wheel',dismiss,true);
      document.removeEventListener('keydown',navigation);
      window.removeEventListener('resize',dismiss);
    };
  },[]);
  useLayoutEffect(()=>{
    if(!target||!card.current)return;
    if(!target.node.isConnected){setTarget(null);return;}
    const a=target.node.getBoundingClientRect(), box=card.current.getBoundingClientRect();
    const x=a.left+a.width/2;
    const left=Math.max(8,Math.min(innerWidth-box.width-8,x-box.width/2));
    const above=a.top>box.height+18;
    const top=above?a.top-box.height-10:Math.min(innerHeight-box.height-8,a.bottom+10);
    setPos({top,left,above,tip:Math.max(14,Math.min(box.width-14,x-left))});
  },[target,primer]);
  if(!target||!primer||!attrs)return null;
  const stamp=primer.createdAt??primer.addedAt;
  return <div ref={card} role="tooltip" aria-label="Primer details" style={{top:pos.top,left:pos.left}}
    className={'fixed z-[80] w-fit max-w-[min(320px,90vw)] rounded-md border border-current/10 bg-white px-4 py-3 text-[13px] text-navy shadow-lg dark:bg-navy-700 dark:text-white '+(target.pinned?'':'pointer-events-none')}>
    <span aria-hidden className="absolute size-3 -translate-x-1/2 rotate-45 bg-inherit"
      style={{left:pos.tip,...(pos.above?{bottom:-6}:{top:-6})}}/>
    <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-2 [&_dt]:font-semibold">
      <dt>Name</dt><dd><button tabIndex={target.pinned?0:-1} className="text-left break-words text-blue-700 hover:underline dark:text-sky-300"
        onClick={()=>{setTarget(null);open(primer.id);}}>{primer.name}</button></dd>
      <dt>Repository</dt><dd><PrimerLocation primer={primer}/></dd>
      <dt>Type</dt><dd>DNA oligo · {primer.sequence.length} nt</dd>
      <dt>Position</dt><dd>{formatBases(Number(attrs.siteStart)+1)}–{formatBases(Number(attrs.siteEnd))} {attrs.strand==='1'?'→':'←'}</dd>
      {typeof primer.author==='string'&&primer.author&&<><dt>Author</dt><dd>{primer.author}</dd></>}
      {stamp&&Number.isFinite(Date.parse(stamp))&&<><dt>{primer.createdAt?'Created':'Added'}</dt><dd>{new Date(stamp).toLocaleString()}</dd></>}
    </dl>
  </div>;
}
