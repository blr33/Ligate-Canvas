import {serializeRecord,parseRecord} from '../core/recordFile';
import type { NotebookEntry, NoteBlock } from '../core/types';
import { clean } from './NotePrint';

export function saveNote(entry: NotebookEntry) {
  const a = document.createElement('a');
  a.download = (entry.name || 'Note').replace(/[\\/:*?"<>|]/g,'_') + '.ligatenote';
  a.href = URL.createObjectURL(new Blob([serializeRecord(entry)], {type:'application/json'}));
  a.click();
  window.dispatchEvent(new Event('ligate-save'));
  setTimeout(() => URL.revokeObjectURL(a.href),30000);
}

const strings = (v: unknown): v is string[] => Array.isArray(v) && v.every(x=>typeof x === 'string');
function valid(b: NoteBlock) {
  if (!b || typeof b.id !== 'string') return false;
  switch (b.kind) {
    case 'text': return typeof b.text === 'string' && (b.html === undefined || typeof b.html === 'string');
    case 'date': return typeof b.date === 'string' && /^\d{4}-\d\d-\d\d$/.test(b.date);
    case 'image': return (b.width===undefined||(Number.isSafeInteger(b.width)&&b.width>0)) && typeof b.caption === 'string' && typeof b.src === 'string' &&
      /^data:image\/(png|jpeg|gif|webp);base64,[a-z0-9+/=]+$/i.test(b.src);
    case 'table': return typeof b.caption === 'string' && strings(b.header) && b.header.length &&
      Array.isArray(b.rows) && b.rows.every(r=>strings(r) && r.length === b.header.length) &&
      (b.align === undefined || (Array.isArray(b.align) && b.align.every(r=>strings(r) && r.every(v=>['left','center','right'].includes(v)))));
    default: return false;
  }
}

export function readNote(text: string): NotebookEntry {
  const n = parseRecord(text) as NotebookEntry;
  if(n?.attachment && (typeof n.attachment.name!=='string'||typeof n.attachment.data!=='string'||
      !/^[a-zA-Z0-9+/]*={0,2}$/.test(n.attachment.data)))throw Error('Invalid attachment');
  if (n?.kind !== 'notebook' || typeof n.name !== 'string' || !strings(n.links) ||
    !Array.isArray(n.blocks) || !n.blocks.length || !n.blocks.every(valid) ||
    new Set(n.blocks.map(b=>b.id)).size !== n.blocks.length ||
    !Number.isFinite(Date.parse(n.createdAt)) || !Number.isFinite(Date.parse(n.updatedAt))) throw Error('Invalid note');
  for (const b of n.blocks) if (b.kind === 'text' && b.html !== undefined) b.html = clean(b.html);
  return n;
}
