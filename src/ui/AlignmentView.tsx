import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { GAP, NOT_COVERED, type AlignedRow, type MultipleAlignment } from '../core/msa';
import { buttonClass, inputClass } from './Modal';
import { formatBases } from './geometry';

interface Props {
  alignments: MultipleAlignment[];
  activeId: string | null;
  onSelect: (id: string) => void;
  onRemove: (id: string) => void;
  onDescribe: (id: string, name: string, runAt: string | undefined) => void;
}

/** Bases per line never drops below this, however narrow the window. */
const MIN_PER_LINE = 10;

/** Width of the gutter holding the row names, in characters. */
function gutterFor(rows: Array<{ name: string }>): number {
  return Math.min(24, Math.max(10, ...rows.map((r) => r.name.length))) + 2;
}

/**
 * Saved alignments: the runs down the left, and the one in hand laid out in
 * blocks, every row in step, with anything that disagrees with the reference
 * in red so a real change stands out from the hundreds of bases that match.
 */
export default function AlignmentView({ alignments, activeId, onSelect, onRemove, onDescribe }: Props) {
  const active = alignments.find((a) => a.id === activeId) ?? alignments[0];

  if (alignments.length === 0) {
    return (
      <div className="px-5 py-10 text-center">
        <svg viewBox="0 0 52 34" width="52" className="mx-auto mb-3" stroke="currentColor" strokeWidth="4" strokeLinecap="round" aria-hidden>
          <path d="M3 4H49 M7 13H32 M19 22H46 M12 31H35" opacity=".25"/>
          <path d="M12 13H18 M29 22H37 M21 31H25" stroke="#159d8e"/>
        </svg>
        <p className="mb-1 font-semibold">No saved alignments</p>
        <p className="opacity-70">Use Create alignment to add reads or compare sequences.</p>
      </div>
    );
  }

  return (
    <div className="flex h-full flex-col">
      <ul className="flex shrink-0 overflow-x-auto border-b border-current/10 text-[12px]">
        {alignments.map((alignment) => (
          <li key={alignment.id}>
            <button
              className={`block max-w-64 whitespace-nowrap px-3 py-2 text-left ${alignment.id === active?.id ? 'bg-teal/20' : 'hover:bg-current/5'}`}
              onClick={() => onSelect(alignment.id)}
            >
              <span className="block truncate font-medium">{alignment.name}</span>
              <span className="block truncate opacity-60">
                {`${alignment.method==='template'?(alignment.rows.length-1)+(alignment.rows.length===2?' read':' reads'):alignment.rows.length+' sequences'} · ${whenToRead(alignment)}`}
              </span>
            </button>
          </li>
        ))}
      </ul>
      {active && <AlignmentPane key={active.id} alignment={active} onRemove={onRemove} onDescribe={onDescribe} />}
    </div>
  );
}

/** The run date if the user gave one, otherwise when Ligate built it. */
function whenToRead(alignment: MultipleAlignment): string {
  if (alignment.runAt) return `run ${alignment.runAt}`;
  return new Date(alignment.createdAt).toLocaleString(undefined, {
    day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit',
  });
}

function AlignmentPane({ alignment, onRemove, onDescribe }: {
  alignment: MultipleAlignment;
  onRemove: (id: string) => void;
  onDescribe: (id: string, name: string, runAt: string | undefined) => void;
}) {
  const { ref, perLine } = useColumnsPerLine(alignment.rows);
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(alignment.name);
  const [runAt, setRunAt] = useState(alignment.runAt ?? '');

  const blocks = useMemo(() => {
    const out: number[] = [];
    for (let i = 0; i < alignment.columns; i += perLine) out.push(i);
    return out;
  }, [alignment.columns, perLine]);

  const reference = alignment.rows[0];
  const nameWidth = gutterFor(alignment.rows);

  return (
    <div className="flex min-w-0 flex-1 flex-col">
      <div className="flex flex-wrap items-center gap-3 border-b border-current/10 px-4 py-2 text-[12px]">
        {editing ? (
          <>
            <input className={`${inputClass} w-48`} value={name} onChange={(e) => setName(e.target.value)} aria-label="Alignment name" />
            <label className="flex items-center gap-2">
              <span className="opacity-65">Sequencing run</span>
              <input
                className={`${inputClass} w-40`}
                type="date"
                value={runAt}
                onChange={(e) => setRunAt(e.target.value)}
                aria-label="Sequencing run date"
              />
            </label>
            <button
              className={buttonClass}
              onClick={() => { onDescribe(alignment.id, name.trim() || alignment.name, runAt || undefined); setEditing(false); }}
            >
              Save
            </button>
          </>
        ) : (
          <>
            <h2 className="font-semibold">{alignment.name}</h2>
            <span className="opacity-65">
              {alignment.method === 'template'
                ? `${alignment.method==='template'?(alignment.rows.length-1)+(alignment.rows.length===2?' read':' reads'):alignment.rows.length+' sequences'} against ${alignment.referenceName}`
                : `${alignment.rows.length} sequences, aligned to each other`}
            </span>
            <span className="opacity-65">
              {alignment.runAt
                ? `Sequencing run ${alignment.runAt}, aligned ${new Date(alignment.createdAt).toLocaleString()}`
                : `Aligned ${new Date(alignment.createdAt).toLocaleString()}`}
            </span>
            <button className={buttonClass} onClick={() => setEditing(true)}>Name and date…</button>
            <button className={buttonClass} onClick={() => onRemove(alignment.id)}>Remove</button>
          </>
        )}
      </div>

      {alignment.problems.length > 0 && (
        <ul className="border-b border-current/10 px-4 py-2 text-[12px] text-amber">
          {alignment.problems.map((p) => <li key={p}>{p}</li>)}
        </ul>
      )}

      <div ref={ref} className="seq-mono min-h-0 flex-1 overflow-auto p-4 text-[12px] leading-[1.35]">
        {blocks.map((from) => {
          const to = Math.min(from + perLine, alignment.columns);
          const referenceChunk = reference?.aligned.slice(from, to) ?? '';
          return (
            <div key={from} className="mb-4">
              <div className="flex opacity-45">
                <span className="shrink-0 pr-2 text-right" style={{ width: `${nameWidth}ch` }}>
                  {firstPositionLabel(alignment, from, to)}
                </span>
                <span className="whitespace-pre">{ruler(alignment, from, to)}</span>
              </div>
              {alignment.rows.map((row, r) => (
                <div key={row.id} className="flex">
                  <span
                    className={`shrink-0 truncate pr-2 text-right ${r === 0 ? 'font-semibold' : 'opacity-70'}`}
                    style={{ width: `${nameWidth}ch` }}
                    title={`${row.name}${row.strand === undefined ? '' : row.strand === 1 ? ' (top strand)' : ' (bottom strand)'}`}
                  >
                    {row.name}
                  </span>
                  <span className="whitespace-pre">
                    {r === 0
                      ? referenceChunk
                      : runsOf(referenceChunk, row.aligned.slice(from, to)).map((run, k) => (
                          <span key={k} className={run.differs ? 'text-coral' : undefined}>{run.text}</span>
                        ))}
                  </span>
                </div>
              ))}
            </div>
          );
        })}
      </div>

      <div className="border-t border-current/10 px-4 py-1.5 text-[11px] opacity-65">
        {summary(alignment)}
      </div>
    </div>
  );
}

/** Split a row against the reference into runs, so each span covers many bases. */
export function runsOf(reference: string, row: string): Array<{ text: string; differs: boolean }> {
  const out: Array<{ text: string; differs: boolean }> = [];
  let start = 0;
  let differs = false;
  const at = (i: number): boolean => {
    const base = row[i];
    if (base === undefined || base === NOT_COVERED) return false;
    return base !== reference[i];
  };
  for (let i = 0; i < row.length; i++) {
    const here = at(i);
    if (i === 0) { differs = here; continue; }
    if (here !== differs) {
      out.push({ text: row.slice(start, i), differs });
      start = i;
      differs = here;
    }
  }
  if (row.length > 0) out.push({ text: row.slice(start), differs });
  return out;
}

function ruler(alignment: MultipleAlignment, from: number, to: number): string {
  const cells = new Array<string>(to - from).fill(' ');
  for (let i = from; i < to; i++) {
    const position = alignment.positions[i];
    if (position === null || position === undefined) continue;
    // A mark every ten bases, numbered every fifty.
    if ((position + 1) % 50 === 0) {
      const label = formatBases(position + 1);
      for (let k = 0; k < label.length; k++) {
        const at = i - from - label.length + 1 + k;
        if (at >= 0 && at < cells.length) cells[at] = label[k] as string;
      }
    } else if ((position + 1) % 10 === 0 && cells[i - from] === ' ') {
      cells[i - from] = '\u00b7';
    }
  }
  return cells.join('');
}

function firstPositionLabel(alignment: MultipleAlignment, from: number, to: number): string {
  for (let i = from; i < to; i++) {
    const position = alignment.positions[i];
    if (position !== null && position !== undefined) return formatBases(position + 1);
  }
  return '';
}

function summary(alignment: MultipleAlignment): string {
  const reads = alignment.rows.slice(1);
  if (reads.length === 0) return 'Nothing aligned.';
  const worst = reads.reduce((low: AlignedRow, row) => (row.identity < low.identity ? row : low), reads[0] as AlignedRow);
  const mean = reads.reduce((total, row) => total + row.identity, 0) / reads.length;
  return (
    `${alignment.columns.toLocaleString('en-US')} columns. ` +
    `Mean identity ${(mean * 100).toFixed(1)}%, lowest ${worst.name} at ${(worst.identity * 100).toFixed(1)}%. ` +
    'Anything that disagrees with the reference is in red; a dash is a gap, a blank is a base the read does not cover.'
  );
}

/**
 * How many columns fit on one line, measured rather than assumed, with room
 * for the longest row name in the left-hand gutter.
 */
function useColumnsPerLine(rows: AlignedRow[]) {
  const ref = useRef<HTMLDivElement>(null);
  const [perLine, setPerLine] = useState(60);
  const gutter = gutterFor(rows);

  useLayoutEffect(() => {
    const node = ref.current;
    if (!node) return;
    const measure = () => {
      const probe = document.createElement('span');
      probe.className = 'seq-mono';
      probe.style.cssText = 'position:absolute;visibility:hidden;white-space:pre;font-size:12px';
      probe.textContent = 'M'.repeat(100);
      node.appendChild(probe);
      const charWidth = probe.getBoundingClientRect().width / 100;
      node.removeChild(probe);
      if (!charWidth) return;
      const style = getComputedStyle(node);
      const inner = node.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
      const fits = Math.floor(inner / charWidth) - gutter - 2;
      setPerLine(Math.max(MIN_PER_LINE, Math.floor(fits / 10) * 10));
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    return () => observer.disconnect();
  }, [gutter]);

  return { ref, perLine };
}

export { GAP };
