import {labelInk} from './annotationDisplay';
import {useLayoutEffect,useMemo,useRef,useState} from 'react';
import type {CutSite} from '../core/enzymes';
import {MapBase,MapCaret,useMapCaret} from './MapBases';
import {useStore} from '../state/store';
import {featureColor,type DnaSequence,type Strand} from '../core/types';
import type {Selection} from '../state/store';
import type {Tracks} from '../state/tracks';
import {formatBases,polar} from './geometry';
import {displaySites} from './primerSites';
import {useMapDrag} from './useMapDrag';

interface Props {
  doc:DnaSequence;
  sites:CutSite[];
  tracks:Tracks;
  rings:Map<string,number>;
  rotation:number;
  zoom:number;
  selection:Selection|null;
  onSelect:(range:Selection|null,extend?:boolean)=>void;
}

export function ArcMap({doc,sites,tracks,rings,rotation,zoom,selection,onSelect}:Props){
  const container=useRef<HTMLDivElement>(null);
  const [size,setSize]=useState({width:800,height:500});
  useLayoutEffect(()=>{
    const el=container.current!;
    const measure=()=>setSize({width:el.clientWidth,height:el.clientHeight});
    const observer=new ResizeObserver(measure);
    observer.observe(el);
    measure();
    return ()=>observer.disconnect();
  },[]);
  const {width,height}=size;
  const primers=useMemo(()=>tracks.mapPrimers?displaySites(doc):[],[doc,tracks.mapPrimers]);
  const n=doc.seq.length;
  const wrap=(i:number)=>((i%n)+n)%n;
  const center=wrap(-rotation*n/(2*Math.PI));
  // Magnify the visible interval geometrically. Curvature is exaggerated so even
  // a short section of a long record retains a clear sense of its orientation.
  const progress=(zoom-2)/2;
  const initial=Math.max(.000001,width/(n*.32));
  const pitch=initial*Math.pow(Math.max(1.8,19/initial),progress);
  const letters=pitch>=10;
  const cx=width/2;
  const radius=Math.max(520,width*(1.15+3.5*progress));
  const radians=pitch/radius;
  const half=Math.asin(cx/radius)/radians;
  const left=center-half,right=center+half;
  const offsetFromCenter=(at:number)=>wrap(at-center+n/2)-n/2;
  const caret=useMapCaret(n,true,letters,at=>{
    const offset=offsetFromCenter(at);
    const limit=Math.max(0,half-1);
    if(Math.abs(offset)>limit){
      const shift=offset-Math.sign(offset)*limit;
      useStore.getState().adjustMap('rotation',rotation-shift*2*Math.PI/n,true);
    }
  });
  const caretPos=caret.at===null?null:center+offsetFromCenter(caret.at);
  const angle=(i:number)=>(i-center)*radians-Math.PI/2;
  const segments=(from:number,to:number)=>{
    const end=to<from?to+n:to;
    return [-n,0,n].flatMap(offset=>{
      const a=from+offset,b=end+offset;
      return a<right&&b>left?[{a,b,lo:Math.max(left,a),hi:Math.min(right,b)}]:[];
    });
  };

  // Stack dense cut labels in separate lanes above the backbone.
  const lanes:number[]=[];
  const labels=sites.map(site=>({site,pos:center+wrap(site.topCut-center+n/2)-n/2}))
    .filter(({pos})=>pos>=left&&pos<=right).sort((a,b)=>a.pos-b.pos)
    .map(({site,pos})=>{
      const space=site.enzyme.name.length*7+14;
      const x=Math.max(space/2,Math.min(width-space/2,cx+radius*Math.cos(angle(pos))));
      let lane=lanes.findIndex(end=>end<=x-space/2);
      if(lane<0)lane=lanes.length;
      lanes[lane]=x+space/2;
      return {site,pos,x,lane};
    });
  const top=Math.max(136,Math.min(height*.4,270),114+lanes.length*17);
  const cy=top+radius;
  const point=(pos:number,offset=0)=>polar(cx,cy,radius-offset,angle(pos));
  const xy=(pos:number,offset=0)=>{
    const p=point(pos,offset);
    return p.x+','+p.y;
  };
  const curve=(r:number,forward:boolean)=>'A'+r+' '+r+' 0 0 '+(forward?1:0)+' ';
  const band=(a:number,b:number,outer:number,inner:number)=>
    'M'+xy(a,outer)+curve(radius-outer,true)+xy(b,outer)+'L'+xy(b,inner)+curve(radius-inner,false)+xy(a,inner)+'Z';
  const turn=(pos:number)=>'rotate('+((pos-center)*radians*180/Math.PI)+' '+cx+' '+cy+')';
  const occupied:number[]=[];
  const primerRows=primers.flatMap(p=>segments(p.start,p.end).map(s=>({...s,p})))
    .sort((a,b)=>a.lo-b.lo).map(s=>{
      let row=occupied.findIndex(end=>end<s.lo);
      if(row<0)row=occupied.length;
      occupied[row]=s.hi;
      return {...s,row};
    });
  const firstTrack=(letters?55:37);
  const featureTop=firstTrack+occupied.length*20+8;
  const depth=featureTop+(tracks.mapAnnotations?Math.max(0,...rings.values())+1:0)*23+8;
  const drag=useMapDrag(n,onSelect,(x,y,initialClick)=>{
    const d=radius-Math.hypot(x-cx,cy-y);
    if(initialClick&&(d < -30 || d>depth))return null;
    return wrap(center+Math.atan2(x-cx,cy-y)/radians)/n;
  });
  const minInterval=Math.max(1,65/pitch);
  const power=10**Math.floor(Math.log10(minInterval));
  const tick=letters?20:([1,2,5,10].find(k=>k*power>=minInterval)??10)*power;
  const ticks=[-n,0,n].flatMap(offset=>{
    const values:number[]=[];
    const begin=Math.max(1,Math.ceil(left-offset+.5));
    for(let i=Math.ceil(begin/tick)*tick;i<=Math.min(n,right-offset+.5);i+=tick){
      values.push(i+offset-.5);
    }
    return values;
  });
  const choose=(e:React.MouseEvent,range:Selection)=>{e.stopPropagation();onSelect(range,e.shiftKey);};
  function arrow(a:number,b:number,lo:number,hi:number,y:number,strand:Strand){
    const head=strand===1?b<=right:a>=left;
    if(!head)return band(lo,hi,y,y+15);
    // Cap the tip in screen pixels even at maximum magnification.
    const tip=Math.min(8/pitch,(hi-lo)/3);
    const cut=strand===1?hi-tip:lo+tip;
    const tail=strand===1?lo:hi;
    return 'M'+xy(tail,y)+curve(radius-y,strand===1)+xy(cut,y)+'L'+xy(strand===1?hi:lo,y+7.5)+
      'L'+xy(cut,y+15)+curve(radius-y-15,strand===-1)+xy(tail,y+15)+'Z';
  }
  return <div className="h-full w-full" ref={container}>
    <svg {...drag} {...caret.events} data-arc-map data-step={2*Math.PI/(n*pitch)} role="img" aria-label={'Circular map of '+doc.name}
      width="100%" height={Math.max(height,point(left,depth).y+35)}
      className="touch-none select-none focus:outline-none" fill="currentColor" onClick={()=>onSelect(null)}>
      <text x={cx} y={top-72-lanes.length*17} textAnchor="middle" fontSize={18} fontWeight={600}>{doc.name}</text>
      <text x={cx} y={top-51-lanes.length*17} textAnchor="middle" fontSize={12} opacity=".7">{formatBases(n)} bp</text>
      {selection&&segments(selection.start,selection.end).map(({a,b,lo,hi})=>
        <g key={a} data-radial-selection className="pointer-events-none">
          <path d={band(lo,hi,-25,depth)} fill="#54c6aa" fillOpacity=".46"/>
          {[a,b].filter(i=>i>=left&&i<=right).map(i=><g key={i} transform={turn(i)}>
            <line x1={cx} x2={cx} y1={top-25} y2={top+depth} stroke="currentColor" strokeWidth="1.5"/>
            <circle cx={cx} cy={top-25} r={3.5} fill="var(--accent)" stroke="var(--paper)"/>
          </g>)}
        </g>)}
      <path d={'M'+xy(left)+curve(radius,true)+xy(right)} fill="none" stroke="currentColor" strokeWidth={letters?1:4} opacity=".55"/>
      {tracks.axis && <g data-map-ruler className="pointer-events-none">
        {ticks.map(i=><g key={i} transform={turn(i)}>
          <line x1={cx} x2={cx} y1={top} y2={top+7} stroke="currentColor"/>
          <text x={cx} y={top+(letters?38:21)} textAnchor="middle" fontSize={11} fontWeight={600}>{formatBases(wrap(Math.floor(i))+1)}</text>
        </g>)}
      </g>}
      {labels.map(({site,pos,x,lane},i)=>{
        const start=wrap(site.siteStart);
        const y=top-35-lane*17;
        return <g key={i} className="cursor-pointer hover:underline" onClick={e=>choose(e,{start,end:Math.min(n,start+site.enzyme.size),strand:site.strand})}>
          <polyline points={xy(pos)+' '+xy(pos,-23)+' '+x+','+(y+3)} stroke="currentColor" opacity=".42" fill="none"/>
          <text x={x} y={y} fontSize={12} textAnchor="middle">{site.enzyme.name}</text>
        </g>;
      })}
      {letters && Array.from({length:Math.ceil(right)-Math.floor(left)},(_,i)=>{
        const pos=Math.floor(left)+i;
        const index=wrap(pos),letter=doc.seq[index]!;
        return <g key={pos} data-arc-base={index+1} transform={turn(pos+.5)+' translate('+cx+' '+top+')'}
          onClick={e=>caret.click(e,index)}>
          <MapBase base={letter} pitch={pitch} showComplement={tracks.complement}/>
        </g>;
      })}
      {caretPos!==null && caretPos>=left && caretPos<=right &&
        <MapCaret at={caret.at!} transform={turn(caretPos)+' translate('+cx+' '+top+')'}/>}
      {primerRows.map(({p,a,b,lo,hi,row},i)=>{
        const y=firstTrack+row*20;
        const name=doc.primers.find(item=>item.id===p.primerId)?.name;
        return <g key={i} className="cursor-pointer" data-attached-primer={p.primerId}
          data-site-start={p.start} data-site-end={p.end} data-strand={p.strand}
          onClick={e=>choose(e,{start:p.start,end:p.end,strand:p.strand})}>
          <path d={arrow(a,b,lo,hi,y,p.strand)} stroke="#b55342" fill="#ffc3ae" fillOpacity=".65"/>
          {name&&tracks.mapLabels&&name.length*7+16<(hi-lo)*pitch&&<text transform={turn((lo+hi)/2)}
            x={cx} y={top+y+11} fill="#612d23" textAnchor="middle" fontSize={10}>{name}</text>}
        </g>;
      })}
      {tracks.mapAnnotations&&doc.features.flatMap(f=>segments(f.start,f.end).map(({a,b,lo,hi})=>{
        const y=featureTop+23*(rings.get(f.id)??0);
        const mid=(lo+hi)/2;
        const room=(hi-lo)*pitch*(1-y/radius);
        return <g key={f.id+'-'+a} className="cursor-pointer hover:brightness-90"
          onClick={e=>choose(e,{start:f.start,end:f.end,strand:f.strand})}>
          <title>{f.name+' · '+(f.start+1)+'–'+f.end}</title>
          <path d={arrow(a,b,lo,hi,y,f.strand)} fill={featureColor(f)}/>
          {tracks.mapLabels&&room>f.name.length*6+16&&<text transform={turn(mid)} x={cx} y={top+y+11}
            fontSize={11} fontWeight={600} textAnchor="middle" fill={labelInk(featureColor(f))}>{f.name}</text>}
        </g>;
      }))}
    </svg>
  </div>;
}
