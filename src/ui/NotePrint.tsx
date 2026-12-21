import DOMPurify from 'dompurify';
import { useRef, useState } from 'react';
import type { NotebookEntry, NoteBlock } from '../core/types';
import Modal, { buttonClass, primaryButtonClass } from './Modal';

export function clean(html: string) {
  const result=DOMPurify.sanitize(html, {
    RETURN_DOM:true, ADD_URI_SAFE_ATTR:['type','checked','data-checklist','color','size','start'],
    ALLOWED_TAGS: ['b','strong','i','em','s','strike','u','sub','sup','br','p','div','h2','h3','h4','input','ul','ol','li','blockquote','pre','code','font','a','mark'],
    ALLOWED_ATTR: ['color','size','href','start','type','checked','data-checklist'], ALLOW_DATA_ATTR: false,
    ALLOWED_URI_REGEXP: /^(https?:\/\/|mailto:)/i,
  });
  if(!result)return "";
  for(const el of result.querySelectorAll('input')){
    if(el.type!=='checkbox'||!el.closest('li'))el.remove();
    else {el.type='checkbox';el.setAttribute('contenteditable','false');}
  }
  return result.innerHTML;
}

export function escapeText(s: string) {
  return s.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
}

export function dateLabel(date: string) {
  return date ? new Date(date + 'T12:00:00').toLocaleDateString(undefined, {weekday:'long', year:'numeric', month:'numeric', day:'numeric'}) : '';
}

export function column(index: number): string {
  return (index >= 26 ? column(Math.floor(index / 26) - 1) : '') + String.fromCharCode(65 + index % 26);
}

function renderBlock(b: NoteBlock, grid: boolean) {
  switch (b.kind) {
    case 'text': return '<section>' + (b.html !== undefined ? clean(b.html) : escapeText(b.text)) + '</section>';
    case 'date': return '<div class="date"><span>▦ &nbsp;' + escapeText(dateLabel(b.date)) + '</span></div>';
    case 'image': return '<figure><figcaption>' + escapeText(b.caption) + '</figcaption>' +
      (/^data:image\/(png|jpeg|gif|webp);base64,[a-z0-9+/=]+$/i.test(b.src) ? '<img '+(b.width&&Number.isSafeInteger(b.width)?'width="'+b.width+'" ':'')+'src="' + b.src + '">' : '') + '</figure>';
    case 'table': {
      const row = (cells: string[], i: number) => '<tr>' + (grid ? '<th>' + i + '</th>' : '') +
        cells.map((c,j) => '<td style="text-align:' + (b.align?.[i-1]?.[j] ?? 'left') + '">' + escapeText(c) + '</td>').join('') + '</tr>';
      return '<table class="grid"><caption>' + escapeText(b.caption) + '</caption><thead>' +
        (grid ? '<tr><th></th>' + b.header.map((_,i) => '<th>' + column(i) + '</th>').join('') + '</tr>' : '') +
        row(b.header,1) + '</thead><tbody>' + b.rows.map((r,i) => row(r,i+2)).join('') + '</tbody></table>';
    }
  }
}

const defaults = {
  title: 'Note title', stamp: 'Print date and time', pages: 'Page numbers',
  grid: 'Table coordinates', images: 'Images', links: 'Linked records',
};
type Options = Record<keyof typeof defaults, boolean>;

function documentHtml(entry: NotebookEntry, links: string[], opts: Options, stamp: string, paper: string, landscape: boolean, fragment?: string) {
  const title = escapeText(entry.name || 'Untitled entry');
  const body = fragment !== undefined ? '<section>' + clean(fragment) + '</section>' :
    entry.blocks.filter(b => opts.images || b.kind !== 'image').map(b => renderBlock(b,opts.grid)).join('');
  return `<!doctype html><html><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:">
<title>${title}</title><style>
@page { size: ${paper} ${landscape?'landscape':'portrait'}; margin: 18mm 14mm;
  @bottom-right {content: ${opts.pages ? 'counter(page) " / " counter(pages)' : 'none'}; font:9pt Arial}
}
body{font: 10.5pt/1.55 Arial,sans-serif;color:#20232b;margin:0 auto;max-width:800px;overflow-wrap:anywhere;print-color-adjust:exact;-webkit-print-color-adjust:exact}
@media screen{body{padding:24px}}
.sheet{width:100%;border-spacing:0;table-layout:fixed}.sheet>thead{break-inside:avoid}.sheet>tbody>tr{break-inside:auto}
header{display:flex;gap:20px;align-items:baseline;font-size:9pt;margin-bottom:10px}
header time{white-space:nowrap}
header span{flex:1;text-align:center}
h1{font-size:25pt;line-height:1.15;border-bottom:1px solid #5878ef;padding-bottom:6px;margin:0 0 16px}
h1,h2,h3,caption,.date{break-after:avoid}
ul[data-checklist]{list-style:none;padding-left:1em}li>input[type=checkbox]{margin-right:0.5em}blockquote{margin:0 0 0 2em}
section,pre{white-space:pre-wrap;margin:14px 0}
.date{background:#f5f6f8;padding:14px;border-top:1px solid #abb0ba}
.date span{border:1px solid #aaafb7;border-radius:20px;padding:5px 9px;background:#e8eaee;font-size:9pt}
.grid{border-collapse:collapse;font-size:9pt;max-width:100%;margin:18px 0}
caption{text-align:left;padding-bottom:5px}
.grid td,.grid th{border:1px solid #c6cad3;padding:5px 10px;white-space:pre-wrap}
.grid th{background:#f4f5f8;font-weight:400}.grid thead td{background:#dee6ff;font-weight:bold}
figure,tr{break-inside:avoid}figure{border:1px solid #c6cad3;padding:12px;margin:14px 0;width:fit-content;max-width:94%}
img{display:block;max-width:100%;height:auto;object-fit:contain;max-height:185mm;margin-top:8px}
figcaption{font-size:9pt;font-weight:bold}
</style></head><body>
<table class="sheet"><thead><tr><td><header>${opts.stamp ? '<time>'+escapeText(stamp)+'</time>' : ''}${opts.title ? '<span>'+title+' · Ligate</span>' : ''}</header></td></tr></thead><tbody><tr><td>
${opts.title ? '<h1>'+title+'</h1>' : ''}
${opts.links && links.length ? '<p>Linked records · '+links.map(escapeText).join(', ')+'</p>' : ''}
${body}</td></tr></tbody></table></body></html>`;
}

export function NoteOutput({entry, links, fragment, partial, close}: {
  entry: NotebookEntry; links: string[]; fragment?: string; partial: boolean; close: () => void;
}) {
  const [opts,setOpts] = useState<Options>({title:true,stamp:true,pages:true,grid:true,images:true,links:!partial});
  const [stamp] = useState(() => new Date().toLocaleString());
  const frame = useRef<HTMLIFrameElement>(null);
  const [paper,setPaper] = useState('letter');
  const [landscape,setLandscape] = useState(false);
  const html = documentHtml(entry,links,opts,stamp,paper,landscape,fragment);
  const [format,setFormat]=useState('pdf');
  const [ready,setReady]=useState('');
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  const disabled=busy||ready!==html;
  function print(){
    setError('');
    try{
      const win=frame.current?.contentWindow;
      if(!win?.document.querySelector('.sheet'))throw Error();
      win.focus();
      win.print();
    }catch{setError('Printing is unavailable here. Save HTML and open it in your browser to print.');}
  }
  const save = async () => {
    if(format==='pdf')return print();
    const preview=frame.current?.contentDocument;
    if(!preview)return;
    setBusy(true);setError('');
    try{
      const file=format==='docx'?await (await import('./noteWord')).wordFile(preview,paper,landscape,opts.pages):
        new Blob([html], {type:'text/html;charset=utf-8'});
      const a = document.createElement('a');
      a.href = URL.createObjectURL(file);
      a.download = (entry.name || 'Note').replace(/[\\/:*?"<>|]/g,'_') + (partial ? ' - selection' : '') + '.'+format;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 30000);
    }catch{setError('Export failed. Check embedded images or try saving as HTML.');}
    finally{setBusy(false);}
  };
  return <Modal wide title={partial ? 'Print selection' : 'Print note'} onClose={close} footer={<>
    <label className="mr-auto flex items-center gap-2 text-xs">Save as
      <select aria-label="Save as" className={buttonClass+' bg-transparent'} disabled={busy} value={format} onChange={e=>setFormat(e.target.value)}>
        <option value="pdf">PDF</option><option value="html">HTML</option><option value="docx">Word (.docx)</option>
      </select>
    </label>
    <button className={buttonClass} onClick={close}>Cancel</button>
    <button className={buttonClass} disabled={disabled} onClick={save}>{busy?'Saving…':'Save '+(format==='docx'?'Word':format.toUpperCase())}</button>
    <button className={primaryButtonClass} disabled={disabled} onClick={print}>Print…</button>
  </>}>
    {error&&<p role="alert" className="text-red-600">{error}</p>}
    <div className="flex flex-wrap gap-3 pb-3">
      <label>Paper <select value={paper} onChange={e=>setPaper(e.target.value)}>
        <option value="letter">Letter</option><option value="A4">A4</option><option value="legal">Legal</option>
      </select></label>
      <label><input type="checkbox" checked={landscape} onChange={()=>setLandscape(!landscape)}/> Landscape</label>
      {(Object.keys(defaults) as (keyof Options)[]).map(k => <label key={k}>
        <input type="checkbox" checked={opts[k]} onChange={() => setOpts({...opts,[k]:!opts[k]})}/> {defaults[k]}
      </label>)}
    </div>
    <iframe className="h-[43vh] w-full border border-current/15 bg-white" sandbox="allow-same-origin allow-modals" title="Print preview" ref={frame} onLoad={()=>setReady(html)} srcDoc={html}/>
    <p className="mt-2 opacity-65">{format==='pdf'?'Choose Save as PDF in the system print dialog. ':''}Turn off browser headers and footers to avoid duplicate titles.</p>
  </Modal>;
}
