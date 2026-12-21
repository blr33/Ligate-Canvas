import {workspace,layout} from './Workspace';
import {saveBlob} from './Portable';
import {useStore} from '../state/store';

export function MapOutput(){
  const style=workspace(s=>s.layout.mapStyle);
  const name=useStore(s=>s.active()?.name);
  function render(){
    const svg=document.querySelector<SVGSVGElement>('.work-panes [data-map-output] svg[role="img"],.work-panes [data-arc-map]');
    if(!svg){useStore.getState().say('Open a map first');return;}
    const clone=svg.cloneNode(true) as SVGSVGElement;
    const box=svg.viewBox.baseVal;
    const width=box.width||svg.width.baseVal.value||svg.clientWidth;
    const height=box.height||svg.height.baseVal.value||svg.clientHeight;
    clone.setAttribute('viewBox',[box.x,box.y,width,height].join(' '));
    clone.setAttribute('width',String(width));clone.setAttribute('height',String(height));
    const copies=clone.querySelectorAll<SVGElement>('*');
    const ink=getComputedStyle(svg).color;
    svg.querySelectorAll<SVGElement>('*').forEach((el,i)=>{
      const copy=copies[i]!,css=getComputedStyle(el);
      for(const key of ['fill','stroke','stroke-width','opacity','font-family','font-size','font-weight','text-anchor','letter-spacing']){
        let value=css.getPropertyValue(key);
        if((key==='fill'||key==='stroke')&&value===ink)value='#192a27';
        if(style==='Monochrome'&&(key==='stroke'||key==='fill')&&value.startsWith('rgb(')){
          const parts=value.match(/\d+/g)!.map(Number);
          const gray=Math.round(parts[0]!*.3+parts[1]!*.59+parts[2]!*.11);
          value='rgb('+[gray,gray,gray].join(',')+')';
        }
        copy.style.setProperty(key,value);
      }
      copy.removeAttribute('class');copy.removeAttribute('tabindex');
    });
    clone.removeAttribute('class');clone.removeAttribute('style');
    clone.querySelectorAll('[data-radial-selection],[data-map-caret]').forEach(el=>el.remove());
    return clone;
  }
  return <div className="map-output">
    <select aria-label="Map style" value={style} onChange={e=>layout({mapStyle:e.target.value})}>
      {['Canvas','Detailed','Publication','Monochrome','Presentation'].map(x=><option key={x}>{x}</option>)}
    </select>
    <button onClick={()=>{
      const svg=render();
      if(svg)saveBlob(new Blob([new XMLSerializer().serializeToString(svg)],{type:'image/svg+xml'}),name+'.svg');
    }}>Save SVG</button>
    <button onClick={()=>{
      const svg=render();
      if(!svg)return;
      const frame=document.createElement('iframe');
      frame.style.cssText='position:fixed;left:-200vw;width:1000px;height:750px';
      document.body.append(frame);
      const target=frame.contentWindow!;
      svg.style.cssText='display:block;max-width:100%;max-height:95vh;margin:auto';
      target.document.title=name??'Map';target.document.body.appendChild(svg);
      target.onafterprint=()=>frame.remove();
      target.focus();target.print();
      setTimeout(()=>frame.remove(),120000);
    }}>Print / PDF</button>
  </div>;
}
