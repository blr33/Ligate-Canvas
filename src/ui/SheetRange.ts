import { useEffect, useRef, useState, type HTMLAttributes } from 'react';

type Point = { row:number; col:number };
type Range = { from:Point; to:Point };

function position(node:EventTarget|null):Point|undefined {
  if (!(node instanceof Element)) return;
  const cell=node.closest('td');
  const row=cell?.parentElement;
  if (!cell || !(row instanceof HTMLTableRowElement) ||
      cell.cellIndex===0 || cell===row.lastElementChild) return;
  return {row:row.sectionRowIndex,col:cell.cellIndex};
}

// Delegate events to the table so wide sheets don't need listeners on each cell.
export function useSheetRange(rows:string) {
  const table=useRef<HTMLTableElement>(null);
  const [range,setRange]=useState<Range>();
  const dragging=useRef(false);
  useEffect(()=>{
    const stop=()=>{dragging.current=false;};
    window.addEventListener('pointerup',stop);
    window.addEventListener('pointercancel',stop);
    return ()=>{
      window.removeEventListener('pointerup',stop);
      window.removeEventListener('pointercancel',stop);
    };
  },[]);
  useEffect(()=>setRange(undefined),[rows]);
  const bounds=range && {
    top:Math.min(range.from.row,range.to.row),bottom:Math.max(range.from.row,range.to.row),
    left:Math.min(range.from.col,range.to.col),right:Math.max(range.from.col,range.to.col),
  };
  useEffect(()=>{
    const body=table.current?.tBodies[0];
    if(!body||!bounds)return;
    const marked:HTMLTableCellElement[]=[];
    for(let r=bounds.top;r<=bounds.bottom;r++){
      for(let c=bounds.left;c<=bounds.right;c++){
        const cell=body.rows[r]?.cells[c];
        if(cell){cell.dataset.range='true';marked.push(cell);}
      }
    }
    return ()=>marked.forEach(cell=>delete cell.dataset.range);
  },[range,rows]);
  const events:HTMLAttributes<HTMLTableElement>={
    onBlur(e){
      if(!e.currentTarget.contains(e.relatedTarget))setRange(undefined);
    },
    onPointerDown(e){
      const point=position(e.target);
      if(!point||e.button!==0||e.pointerType==='touch')return;
      dragging.current=true;
      if(e.shiftKey&&range)e.preventDefault();
      setRange({from:e.shiftKey&&range?range.from:point,to:point});
      if(!(e.target instanceof HTMLInputElement))table.current?.focus({preventScroll:true});
    },
    onPointerMove(e){
      if(!dragging.current||!(e.buttons&1)||!range)return;
      const point=position(e.target);
      if(!point||point.row===range.to.row&&point.col===range.to.col)return;
      setRange({...range,to:point});
      window.getSelection()?.removeAllRanges();
    },
    onFocus(e){
      const point=position(e.target);
      if(point&&!dragging.current)setRange({from:point,to:point});
    },
    onKeyDown(e){
      if(e.key==='Escape')setRange(undefined);
      if(!range||!e.shiftKey||!e.key.startsWith('Arrow'))return;
      e.preventDefault();e.stopPropagation();
      const row=range.to.row+Number(e.key==='ArrowDown')-Number(e.key==='ArrowUp');
      const col=range.to.col+Number(e.key==='ArrowRight')-Number(e.key==='ArrowLeft');
      const cell=table.current?.tBodies[0]?.rows[row]?.cells[col];
      if(!cell||col===0||cell===cell.parentElement?.lastElementChild)return;
      setRange({...range,to:{row,col}});
      cell.scrollIntoView({block:'nearest',inline:'nearest'});
    },
    onCopy(e){
      if(!bounds)return;
      const target=e.target;
      if(bounds.top===bounds.bottom&&bounds.left===bounds.right&&target instanceof HTMLInputElement&&
        target.selectionStart!==target.selectionEnd)return;
      const lines:string[]=[];
      for(let r=bounds.top;r<=bounds.bottom;r++){
        const cells:string[]=[];
        for(let c=bounds.left;c<=bounds.right;c++){
          const cell=table.current?.tBodies[0]?.rows[r]?.cells[c];
          const field=cell?.querySelector<HTMLInputElement|HTMLSelectElement>('input,select');
          cells.push(field instanceof HTMLInputElement&&field.type==='checkbox'?String(field.checked):field?.value??cell?.innerText??'');
        }
        lines.push(cells.join('\t'));
      }
      e.preventDefault();e.stopPropagation();
      e.clipboardData.setData('text/plain',lines.join('\n'));
    },
  };
  return {table,events,bounds};
}
