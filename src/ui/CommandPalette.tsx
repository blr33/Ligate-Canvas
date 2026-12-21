import { useStore } from '../state/store';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { Menu } from './commands';
import { allCommands, formatShortcut } from './commands';

interface Props {
  menus: Menu[];
  onClose: () => void;
}

/** Every menu command in one searchable list. */
export default function CommandPalette({ menus, onClose }: Props) {
  const store = useStore();
  const [query, setQuery] = useState('');
  const [cursor, setCursor] = useState(0);
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => { input.current?.focus(); }, []);

  const results = useMemo(() => {
    const commands = allCommands(menus).filter((c) => c.run !== undefined && c.enabled !== false);
    const q = query.trim().toLowerCase();
    if (!q) return commands.slice(0, 40);
    const jumps: ReturnType<typeof allCommands> = [];
    const doc = store.active();
    const bases = q.replace(/\s/g,'').toUpperCase();
    const position = Number(q.replace(/^#/, ''));
    const jump = (start: number, length: number) => {
      if (store.view !== 'split') store.setView('sequence');
      store.select({start,end:start+length,strand:1});
    };
    if (doc && /^#?\d+$/.test(q) && position >= 1 && position <= doc.seq.length) {
      jumps.push({id:'jump',menu:'Position',label:'Go to base '+position,run:()=>jump(position-1,1)});
    }
    if (doc && /^[ACGTN]+$/.test(bases)) {
      for (let i=doc.seq.indexOf(bases); i>=0 && jumps.length<20; i=doc.seq.indexOf(bases,i+1)) {
        const start=i;
        jumps.push({id:'match'+i,menu:'Sequence',label:'Match at base '+(start+1),run:()=>jump(start,bases.length)});
      }
    }
    for (const item of store.items()) {
      if (item.name.toLowerCase().includes(q)) jumps.push({id:'file'+item.id,menu:'File',label:item.name,run:()=>store.setActive(item.id)});
    }
    return jumps.concat(commands
      .map((c) => ({ c, score: score(`${c.menu} ${c.label}`.toLowerCase(), q) }))
      .filter((r) => r.score > 0)
      .sort((a, b) => b.score - a.score)
      .slice(0, 40)
      .map((r) => r.c)).slice(0,40);
  }, [menus, query, store]);

  useEffect(() => { setCursor(0); }, [query]);

  const choose = (index: number) => {
    const command = results[index];
    if (!command) return;
    command.run?.();
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-100 flex items-start justify-center bg-black/35 pt-[12vh]"
      onMouseDown={onClose}
    >
      <div
        className="w-[min(560px,92vw)] overflow-hidden rounded-lg border border-black/10 bg-white text-navy shadow-2xl dark:border-white/10 dark:bg-navy-700 dark:text-white"
        onMouseDown={(e) => e.stopPropagation()}
      >
        <input
          ref={input}
          value={query}
          aria-label="Search commands, open files, base positions or sequences"
          placeholder="Search commands"
          className="w-full border-b border-current/10 bg-transparent px-4 py-3 text-[13px] outline-none"
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Escape') onClose();
            if (e.key === 'ArrowDown') { e.preventDefault(); setCursor((c) => Math.min(c + 1, results.length - 1)); }
            if (e.key === 'ArrowUp') { e.preventDefault(); setCursor((c) => Math.max(c - 1, 0)); }
            if (e.key === 'Enter') { e.preventDefault(); choose(cursor); }
          }}
        />
        <p className="px-4 pt-2 text-xs opacity-60">Search open files, type a base position or paste a sequence</p>
        <ul className="max-h-[52vh] overflow-auto py-1 text-[12px]">
          {results.length === 0 && <li className="px-4 py-3 opacity-55">Nothing matches.</li>}
          {results.map((c, i) => (
            <li key={c.id}>
              <button
                className={[
                  'flex w-full items-center justify-between gap-6 px-4 py-1.5 text-left',
                  i === cursor ? 'bg-teal/25' : 'hover:bg-current/5',
                ].join(' ')}
                onMouseEnter={() => setCursor(i)}
                onClick={() => choose(i)}
              >
                <span>
                  <span className="opacity-45">{c.menu}</span>
                  <span className="mx-1.5 opacity-30"> › </span>
                  <span>{c.label}</span>
                </span>
                {c.shortcut && <span className="opacity-45">{formatShortcut(c.shortcut)}</span>}
              </button>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

/** Subsequence match: every letter of the query in order, contiguous runs score higher. */
function score(text: string, query: string): number {
  let i = 0;
  let total = 0;
  let run = 0;
  for (const ch of text) {
    if (i < query.length && ch === query[i]) {
      i++;
      run++;
      total += run;
    } else {
      run = 0;
    }
  }
  return i === query.length ? total : 0;
}
