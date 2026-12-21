import {Document, ExternalHyperlink, Footer, Header, ImageRun, Packer, PageNumber, Paragraph, Table, TableCell, TableRow, TextRun, type IRunOptions} from 'docx';

// Read only the formatted preview so selection boundaries and print options
// are shared by all three export formats.
function paragraphs(root: Element) {
  const result:Paragraph[]=[];
  let runs:(TextRun|ExternalHyperlink)[]=[];
  function flush(depth:number){
    if(runs.length)result.push(new Paragraph({children:runs,indent:{left:depth*360}}));
    runs=[];
  }
  function walk(node:Node,style:IRunOptions={},depth=0,link?:string){
    if(node.nodeType===Node.TEXT_NODE){
      node.textContent?.split('\n').forEach((text,i)=>{
        if(!text&&!i)return;
        const run=new TextRun({...style,text,break:i?1:0});
        runs.push(link?new ExternalHyperlink({link,children:[run]}):run);
      });
      return;
    }
    const el=node as Element;
    const tag=el.tagName;
    const block=/^(DIV|P|H[234]|LI|BLOCKQUOTE|UL|OL|PRE)$/.test(tag);
    if(block)flush(depth);
    if(tag==='BLOCKQUOTE'||tag==='UL'||tag==='OL')depth++;
    if(tag==='LI'&&!el.parentElement?.hasAttribute('data-checklist')){
      const parent=el.parentElement!;
      const number=Number(parent.getAttribute('start')||1)+Array.from(parent.children).indexOf(el);
      runs.push(new TextRun(parent.tagName==='OL'?number+'. ':'• '));
    }
    if(tag==='INPUT')runs.push(new TextRun(el.hasAttribute('checked')?'☑ ':'☐ '));
    if(tag==='BR')runs.push(new TextRun({break:1}));
    if(tag==='A')link=el.getAttribute('href')||undefined;
    const font=el.getAttribute('color');
    const size=Number(el.getAttribute('size'));
    const next:IRunOptions={
      ...style,
      ...(/^H[234]$/.test(tag)?{bold:true,size:tag==='H2'?34:tag==='H3'?28:24}:{}),
      ...(['STRONG','B'].includes(tag)?{bold:true}:{}),
      ...(['I','EM'].includes(tag)?{italics:true}:{}),
      ...(['S','STRIKE'].includes(tag)?{strike:true}:{}),
      ...(tag==='U'||link?{underline:{}}:{}),
      ...(tag==='SUP'?{superScript:true}:{}),...(tag==='SUB'?{subScript:true}:{}),
      ...(tag==='PRE'||tag==='CODE'?{font:'Courier New'}:{}),
      ...(font&&/^#[0-9a-f]{6}$/i.test(font)?{color:font.slice(1)}:{}),
      ...(size>=1&&size<=7?{size:[0,15,20,24,27,36,48,72][size]}:{}),
    };
    el.childNodes.forEach(child=>walk(child,next,depth,link));
    if(block)flush(depth);
  }
  walk(root);
  flush(0);
  return result;
}

export async function wordFile(preview:DocumentFragment|globalThis.Document,paper:string,landscape:boolean,pages:boolean){
  const children:(Paragraph|Table)[]=[];
  const cell=preview.querySelector('.sheet > tbody > tr > td');
  if(!cell)throw Error('Print preview is unavailable.');
  for(const el of cell.children){
    if(el.tagName==='SECTION')children.push(...paragraphs(el));
    else if(el.tagName==='TABLE'){
      const grid=el as HTMLTableElement;
      if(grid.caption)children.push(new Paragraph(grid.caption.textContent||''));
      children.push(new Table({rows:Array.from(grid.rows,row=>new TableRow({
        children:Array.from(row.cells,c=>new TableCell({children:[new Paragraph({
          text:c.textContent||'',alignment:c.style.textAlign==='right'?'right':c.style.textAlign==='center'?'center':'left'
        })]}))
      }))}));
    }else if(el.tagName==='FIGURE'){
      children.push(new Paragraph(el.textContent||''));
      const image=el.querySelector('img');
      if(!image)continue;
      await image.decode();
      const scale=Math.min(Number(image.getAttribute('width'))||image.naturalWidth,550,660*image.naturalWidth/image.naturalHeight)/image.naturalWidth;
      const canvas=document.createElement('canvas');
      canvas.width=Math.max(1,Math.round(image.naturalWidth*scale*2));
      canvas.height=Math.max(1,Math.round(image.naturalHeight*scale*2));
      const ctx=canvas.getContext('2d');
      if(!ctx)throw Error('Cannot export this image.');
      ctx.drawImage(image,0,0,canvas.width,canvas.height);
      const data=Uint8Array.from(atob(canvas.toDataURL().split(',')[1]!),c=>c.charCodeAt(0));
      children.push(new Paragraph({children:[new ImageRun({type:'png',data,
        transformation:{width:canvas.width/2,height:canvas.height/2}})]}));
    }else children.push(new Paragraph({children:[new TextRun({
      text:el.textContent||'',bold:el.tagName==='H1'||el.classList.contains('date'),size:el.tagName==='H1'?46:22
    })]}));
  }
  const header=Array.from(preview.querySelectorAll('header > *'),el=>el.textContent).join('     ');
  const width=paper==='A4'?11906:12240;
  const height=paper==='A4'?16838:paper==='legal'?20160:15840;
  return Packer.toBlob(new Document({sections:[{
    properties:{page:{size:{width,height,orientation:landscape?'landscape':'portrait'}}},
    headers:{default:new Header({children:[new Paragraph(header)]})},
    footers:pages?{default:new Footer({children:[new Paragraph({alignment:'right',
      children:[new TextRun({children:[PageNumber.CURRENT,' / ',PageNumber.TOTAL_PAGES]})]})]})}:undefined,
    children
  }]}));
}
