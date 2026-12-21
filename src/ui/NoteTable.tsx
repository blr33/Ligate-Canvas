import { useRef, useState } from 'react';
import type { NoteBlock } from '../core/types';
import { column } from './NotePrint';

type Table = Extract<NoteBlock,{kind:'table'}>;
type Cell = {r:number; c:number};
const address = ({r,c}:Cell) => column(c)+(r+1);

export function NoteTable({block,onChange}:{block:Table; onChange:(next:Table)=>void}) {
  const [fold,setFold] = useState(false);
  const [wide,setWide] = useState(false);
  const [anchor,setAnchor] = useState<Cell>({r:0,c:0});
  const [end,setEnd] = useState(anchor);
  const [warning,warn] = useState('');
  const grid = useRef<HTMLTableElement>(null);
  const rows = [block.header,...block.rows];
  const width = block.header.length;
  const top=Math.min(anchor.r,end.r), bottom=Math.max(anchor.r,end.r);
  const left=Math.min(anchor.c,end.c), right=Math.max(anchor.c,end.c);
  const multi=top!==bottom || left!==right;
  const range = rows.slice(top,bottom+1).map(row=>row.slice(left,right+1));
  function select(cell:Cell, extend=false) {
    if(!extend) setAnchor(cell);
    setEnd(cell);
  }
  function commit(data:string[][], align=block.align) {
    warn('');
    onChange({...block,align,header:data[0]!,rows:data.slice(1)});
  }
  function alignRange(direction:'left'|'center'|'right') {
    const align = rows.map((row,r)=>row.map((_,c)=>
      r>=top && r<=bottom && c>=left && c<=right ? direction : block.align?.[r]?.[c] ?? 'left'));
    commit(rows,align);
  }
  function paste(data:string[][]) {
    const h=Math.max(rows.length,top+data.length);
    const w=Math.max(width,left+data.reduce((max,row)=>Math.max(max,row.length),0));
    if(h*w>30000 && h*w>rows.length*width) return warn('Paste a smaller range (30,000 cells maximum).');
    const next=Array.from({length:h},(_,r)=>Array.from({length:w},(_,c)=>data[r-top]?.[c-left]??rows[r]?.[c]??''));
    commit(next);
    setAnchor({r:top,c:left});
    setEnd({r:top+data.length-1,c:left+data[0]!.length-1});
  }
  function focus(r:number,c:number,extend:boolean) {
    const input=grid.current?.querySelector<HTMLInputElement>('[data-address="'+address({r,c})+'"]');
    if(!input) return;
    input.focus();
    input.select();
    select({r,c},extend);
  }
  return <figure className={wide?'fixed inset-3 z-50 flex flex-col rounded-lg border border-current/20 bg-white p-3 shadow-xl dark:bg-navy-700':'rounded border border-current/15'}
    onKeyDown={e=>{if(e.key==='Escape')setWide(false);}}>
    <figcaption className="flex items-center gap-3 px-2 py-1 text-xs">
      {!wide && <button aria-label={fold?'Expand table':'Collapse table'} onClick={()=>setFold(!fold)}>{fold?'▸':'▾'}</button>}
      <input className="min-w-0 flex-1 bg-transparent font-medium" aria-label="Table caption" value={block.caption}
        onChange={e=>onChange({...block,caption:e.target.value})}/>
      <span className="opacity-60">{fold?rows.length+' × '+width:address(anchor)+(multi?'–'+address(end):'')}</span>
      {!fold && <button onClick={()=>setWide(!wide)}>{wide?'Done':'Full screen'}</button>}
    </figcaption>
    {!fold && <>
      <div className={'overflow-auto '+(wide?'flex-1':'max-h-80')}>
        <table ref={grid} className="w-full table-fixed text-xs" style={{minWidth:44+width*115}}
          onCopy={e=>{
            const el=e.target as HTMLInputElement;
            if(!multi && el.selectionStart!==el.selectionEnd) return;
            e.preventDefault();
            e.clipboardData.setData('text/plain',range.map(row=>row.join('\t')).join('\n'));
          }}
          onPaste={e=>{
            const value=e.clipboardData.getData('text/plain').replace(/\r\n?/g,'\n').replace(/\n$/,'');
            if(!/[\t\n]/.test(value) && !multi) return;
            e.preventDefault();
            paste(value.split('\n').map(line=>line.split('\t')));
          }}>
          <thead className="sticky top-0 z-10 bg-slate-100 dark:bg-navy"><tr><th className="w-11"/>
            {block.header.map((_,c)=><th key={c} className="group/col py-1 font-normal">
              {column(c)}
              {width>1 && <button className="float-right px-2 opacity-0 group-hover/col:opacity-100 focus:opacity-100"
                aria-label={'Remove column '+(c+1)} onClick={()=>{select({r:0,c:0});commit(rows.map(row=>row.filter((_,i)=>i!==c)),block.align?.map(row=>row.filter((_,i)=>i!==c)));}}>×</button>}
            </th>)}
          </tr></thead>
          <tbody>{rows.map((row,r)=><tr key={r}>
            <th className="group/row bg-current/5 font-normal">{r+1}
              {r>0 && block.rows.length>1 && <button aria-label={'Remove row '+r}
                className="ml-1 opacity-0 group-hover/row:opacity-100 focus:opacity-100"
                onClick={()=>{select({r:0,c:0});commit(rows.filter((_,i)=>i!==r),block.align?.filter((_,i)=>i!==r));}}>×</button>}
            </th>
            {row.map((value,c)=>{
              const selected=r>=top && r<=bottom && c>=left && c<=right;
              return <td key={c} className={'border border-current/10 p-0 '+(selected?'bg-teal/20':r===0?'bg-current/5':'')}>
                <input style={{textAlign:block.align?.[r]?.[c]}} data-address={address({r,c})} className="w-full bg-transparent px-2 py-1 outline-none focus:ring-1 focus:ring-teal focus:ring-inset"
                  aria-label={r===0?'Column '+(c+1)+' heading':'Row '+r+', '+block.header[c]} value={value}
                  onChange={e=>{select({r,c});commit(rows.map((line,i)=>i===r?line.map((v,j)=>j===c?e.target.value:v):line));}}
                  onFocus={()=>select({r,c})}
                  onMouseDown={e=>{
                    if(e.button!==0)return;
                    if(e.shiftKey){e.preventDefault();select({r,c},true);}
                    else select({r,c});
                  }}
                  onMouseEnter={e=>{if(e.buttons===1 && grid.current?.contains(document.activeElement))setEnd({r,c});}}
                  onKeyDown={e=>{
                    if(multi && ['Delete','Backspace'].includes(e.key)){
                      e.preventDefault();paste(range.map(line=>line.map(()=>'')));return;
                    }
                    const move: Record<string,number[]>={ArrowUp:[-1,0],ArrowDown:[1,0],ArrowLeft:[0,-1],ArrowRight:[0,1],Enter:[e.shiftKey?-1:1,0]};
                    const delta=move[e.key];
                    if(!delta || e.altKey || e.metaKey || e.ctrlKey)return;
                    const input=e.currentTarget;
                    if(!multi && !e.shiftKey && input.selectionStart===input.selectionEnd &&
                      ((e.key==='ArrowLeft' && input.selectionStart!==0)||(e.key==='ArrowRight' && input.selectionEnd!==value.length)))return;
                    e.preventDefault();
                    const extend=e.shiftKey && e.key!=='Enter';
                    const origin=extend?end:{r,c};
                    if(extend){
                      const next={r:origin.r+delta[0]!,c:origin.c+delta[1]!};
                      if(rows[next.r]?.[next.c]!==undefined) setEnd(next);
                    }else focus(r+delta[0]!,c+delta[1]!,false);
                  }}/>
              </td>;
            })}
          </tr>)}</tbody>
        </table>
      </div>
      <div className="flex flex-wrap gap-3 px-2 py-1 text-[11px]">
        <button onClick={()=>commit([...rows,block.header.map(()=>'')])}>Add row</button>
        <button onClick={()=>commit(rows.map(row=>[...row,'']))}>Add column</button>
        <select className="bg-transparent" aria-label="Align cells" value="" onChange={e=>alignRange(e.target.value as 'left'|'center'|'right')}>
          <option value="" disabled>Align</option>
          <option value="left">Left</option><option value="center">Center</option><option value="right">Right</option>
        </select>
        {bottom>top && <button onClick={()=>paste(range.map(()=>range[0]!))}>Fill down</button>}
        {right>left && <button onClick={()=>paste(range.map(row=>row.map(()=>row[0]!)))}>Fill right</button>}
        {warning && <span role="alert">{warning}</span>}
      </div>
    </>}
  </figure>;
}
