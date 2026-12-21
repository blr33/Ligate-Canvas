import {workspace} from './Workspace';
import { Glyph } from './Glyph';
import { useMemo, useState } from 'react';
import { buildLineage, type LineageNode } from '../core/lineage';
import { isDna, isNotebook, isProtein, type Item } from '../core/types';
import type { Folder } from '../state/store';
import { describeItem, itemTypeLabel } from './items';

interface Props {
  items: Item[];
  folders: Folder[];
  folderOf: Record<string, string>;
  collapsed: string[];
  activeId: string | null;
  onOpen: (id: string) => void;
  onToggleFolder: (id: string) => void;
  onMove: (itemId: string, folderId: string | null, copy?:boolean) => void;
  destinationId:string|null;
  onRenameFolder: (id: string, name: string) => void;

}

export default function FileTree(props: Props) {
  const { items, folders, folderOf, onMove } = props;
  const [dropTarget, setDropTarget] = useState<string | null | undefined>(undefined);

  const atRoot = useMemo(() => items.filter((i) => folderOf[i.id] === undefined), [items, folderOf]);
  const topFolders = useMemo(() => folders.filter((f) => f.parentId === null), [folders]);

  return (
    <div
      className="min-h-0 flex-1 overflow-auto py-1 text-[12px]"
      onKeyDown={e=>{
        if(!(e.target instanceof HTMLButtonElement)||!['ArrowUp','ArrowDown','ArrowLeft','ArrowRight','Home','End'].includes(e.key))return;
        const row=e.target.closest<HTMLElement>('[data-folder-id],[data-file-id]');
        if(!row)return;
        e.preventDefault();
        const rows=[...e.currentTarget.querySelectorAll<HTMLElement>('[data-folder-id],[data-file-id]')];
        const index=rows.indexOf(row);
        const toggle=row.querySelector<HTMLButtonElement>('[aria-expanded]');
        const expanded=toggle?.getAttribute('aria-expanded')==='true';
        if(toggle && ((e.key==='ArrowLeft' && expanded)||(e.key==='ArrowRight' && !expanded))){
          toggle.click();
          return;
        }
        let next=index;
        if(e.key==='Home')next=0;
        if(e.key==='End')next=rows.length-1;
        if(e.key==='ArrowDown')next++;
        if(e.key==='ArrowUp')next--;
        if(e.key==='ArrowRight'&&expanded&&row.parentElement?.contains(rows[index+1]??null))next++;
        if(e.key==='ArrowLeft'){
          const parent=row.parentElement?.parentElement?.closest('[data-branch]');
          if(parent)next=rows.findIndex(el=>el.parentElement===parent);
        }
        rows[next]?.querySelector<HTMLButtonElement>('button:not([aria-expanded])')?.focus();
      }}
      onDragOver={(e) => { e.preventDefault(); setDropTarget(null); }}
      onDrop={(e) => {
        const id = e.dataTransfer.getData('text/ligate-item');
        if (id) onMove(id, null,e.altKey);
        setDropTarget(undefined);
      }}
    >
      {topFolders.map((folder) => (
        <FolderRow key={folder.id} folder={folder} depth={0} {...props}
                   dropTarget={dropTarget} setDropTarget={setDropTarget} />
      ))}
      {buildLineage(atRoot).map((node) => (
        <ItemRow key={node.item.id} node={node} depth={0} {...props} />
      ))}
      {items.length === 0 && folders.length === 0 && (
        <p className="px-3 py-2 opacity-50">Nothing here yet.</p>
      )}
    </div>
  );
}

function FolderRow({
  folder, depth, items, folders, folderOf, collapsed, activeId, onOpen, onToggleFolder, onMove,
  destinationId, onRenameFolder, dropTarget, setDropTarget,
}: Props & { folder: Folder; depth: number; dropTarget: string | null | undefined; setDropTarget: (id: string | null | undefined) => void }) {
  const [renaming, setRenaming] = useState(false);
  const open = !collapsed.includes(folder.id);
  const inside = items.filter((i) => folderOf[i.id] === folder.id);
  const children = folders.filter((f) => f.parentId === folder.id);
  const count = inside.length+children.length;

  return (
    <div data-branch className="relative">
      {open&&<div aria-hidden className="pointer-events-none absolute inset-y-0 top-6 border-l border-current/10" style={{left:10+depth*12}}/>}
      <div
        className={[
          'group flex items-center gap-1.5 rounded px-1 py-1',
          destinationId===folder.id?'bg-teal/10':'',
          dropTarget === folder.id ? 'bg-teal/25' : 'hover:bg-current/5',
        ].join(' ')}
        data-folder-id={folder.id} data-folder-kind={folder.project?'project':'folder'}
        style={{ paddingLeft: 4 + depth * 12 }}
        onDragOver={(e) => { e.preventDefault(); e.stopPropagation(); setDropTarget(folder.id); }}
        onDragLeave={() => setDropTarget(undefined)}
        onDrop={(e) => {
          // Files from the computer fall through to the window, which opens them.
          const id = e.dataTransfer.getData('text/ligate-item');
          if (id) { e.stopPropagation(); onMove(id, folder.id,e.altKey); }
          setDropTarget(undefined);
        }}
      >
        <button
          className="w-3 shrink-0 opacity-50 hover:opacity-100"
          aria-label={open ? `Collapse ${folder.name}` : `Expand ${folder.name}`}
          aria-expanded={open}
          onClick={() => onToggleFolder(folder.id)}
        >
          {open ? '\u25BE' : '\u25B8'}
        </button>
        <svg width="15" height="15" className={folder.project?'shrink-0 text-teal':'shrink-0 text-amber-600'} viewBox="0 0 24 24"
          fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" aria-hidden>
          <path d={folder.project?'M3 7h18v14H3z M9 7V4h6v3 M3 12h18 M11 11h2v3h-2z':'M3 5h7l2 3h9v12H3z'}/>
        </svg>
        {renaming ? (
          <input
            className="min-w-0 flex-1 rounded border border-teal bg-transparent px-1 outline-none"
            defaultValue={folder.name}
            autoFocus
            aria-label="Folder name"
            onBlur={(e) => { onRenameFolder(folder.id, e.target.value.trim() || folder.name); setRenaming(false); }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
              if (e.key === 'Escape') setRenaming(false);
            }}
          />
        ) : (
          <button className="min-w-0 flex-1 truncate text-left font-medium" onDoubleClick={() => setRenaming(true)}
                  onClick={() => onToggleFolder(folder.id)}>
            {folder.name}
          </button>
        )}
        {folder.project&&<span className="text-[10px] opacity-55">Project</span>}
        <span className="shrink-0 opacity-35">{count}</span>
      </div>

      {open && (
        <>
          {children.map((child) => (
            <FolderRow key={child.id} folder={child} depth={depth + 1}
                       {...{ items, folders, folderOf, collapsed, activeId, onOpen, onToggleFolder, onMove, destinationId, onRenameFolder, dropTarget, setDropTarget }} />
          ))}
          {buildLineage(inside).map((node) => (
            <ItemRow key={node.item.id} node={node} depth={depth + 1}
                     {...{ items, folders, folderOf, collapsed, activeId, onOpen, onToggleFolder, onMove, destinationId, onRenameFolder }} />
          ))}
          {inside.length === 0 && children.length === 0 && (
            <p className="py-1 opacity-35" style={{ paddingLeft: 24 + depth * 12 }}>Empty</p>
          )}
        </>
      )}
    </div>
  );
}

function ItemRow({ node, depth, activeId, onOpen, ...rest }: Props & { node: LineageNode; depth: number }) {
  const { item, children, relation } = node;
  return (
    <div>
      <div
        className={[
          'flex items-center gap-1.5 rounded px-1 py-1',
          item.id === activeId ? 'bg-teal/20' : 'hover:bg-current/5',
        ].join(' ')}
        style={{ paddingLeft: 8 + depth * 12 }}
        data-file-id={item.id} data-chosen={workspace.getState().selected.includes(item.id)}
        draggable
        onDragStart={(e) => e.dataTransfer.setData('text/ligate-item', item.id)}
      >
        {relation && <span aria-hidden className="shrink-0 opacity-35">{'\u2514'}</span>}
        <span aria-hidden className="shrink-0 opacity-60"><Glyph name={isProtein(item)?'protein':isNotebook(item)?'file':'dna'}/></span>
        <button
          className="min-w-0 flex-1 truncate text-left"
          aria-current={item.id===activeId?true:undefined}
          title={relation ? `${itemTypeLabel(item)}, ${relation} the sequence above` : itemTypeLabel(item)}
          onClick={() => onOpen(item.id)}
        >
          {item.name}
        </button>
        {workspace.getState().library.favorites.includes(item.id)&&<span aria-hidden>★</span>}
        {workspace.getState().library.tags[item.id]&&<small className="max-w-16 truncate text-teal">{workspace.getState().library.tags[item.id]}</small>}
        <span className="shrink-0 opacity-40">{isDna(item) || isProtein(item) ? describeItem(item) : ''}</span>
      </div>
      {relation && (
        <p className="-mt-0.5 mb-0.5 truncate opacity-35" style={{ paddingLeft: 8 + depth * 12 + 22 }}>
          {relation}
        </p>
      )}
      {children.map((child) => (
        <ItemRow key={child.item.id} node={child} depth={depth + 1} activeId={activeId} onOpen={onOpen} {...rest} />
      ))}
    </div>
  );
}
