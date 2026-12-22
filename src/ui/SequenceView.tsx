import {selectionPieces,visibleEnd} from './siteSelection';
import {labelInk} from './annotationDisplay';
import {workspace} from './Workspace';
import {Navigator,SequenceTools} from './Navigator';
import { translationMarker } from './translationMarker';
import {CursorDialog,type CursorAction} from './CursorDialog';
import {copied} from './CopyNotice';
import {useZoom} from './Zoom';
import type { Tracks } from './Visibility';
import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { cleanPastedBases, COPY_SPECIAL_LABELS, copySpecial, type CopySpecial } from '../core/edit';
import type { CutSite } from '../core/enzymes';
import { frameRow } from '../core/orf';
import {displaySites} from './primerSites';
import { residueColor } from '../core/protein';
import { complement, reverseComplement, subsequence, translate } from '../core/sequence';
import type { DnaSequence, Feature, Strand } from '../core/types';
import { featureColor } from '../core/types';
import type { Selection } from '../state/store';
import { describeBinding } from './Tables';
import { formatBases } from './geometry';

interface Props {
  doc: DnaSequence;
  cutSites: CutSite[];
  selection: Selection | null;
  onSelect: (selection: Selection | null, extend?: boolean) => Selection | null;
  tracks: Tracks;
  toggleIndices: () => void;
  openTranslation: () => void;
  onDeleteTranslation: (featureId:string) => void;
  onDetachPrimer: (id: string) => void;
  onShowPrimer: (id: string) => void;
  /** Show all three reading frames of both strands, as well as the features' own. */
  showFrames?: boolean;
  /** Where typing goes when nothing is selected: a position between bases. */
  cursor?: number | null;
  onPlaceCursor?: (position: number | null) => void;
  /** Bases typed or pasted: they replace the selection, or go in at the cursor. */
  onType?: (bases: string) => void;
  onDelete?: (direction: 'backward' | 'forward' | 'cut') => void;
  onCreateAnnotation?: () => void;
  onCreatePrimer?: (strand: Strand) => void;
  onMessage?: (message: string | null) => void;
}

/** Bases per line never drops below this, however narrow the window. */
const MIN_PER_LINE = 10;
/** The left gutter holding base numbers, in characters. */
const GUTTER = 8;
const FRAMES = [0, 1, 2] as const;
/** Letters that can be typed into a sequence: bases, IUPAC codes, and U read as T. */
const TYPABLE = /^[acgtnryswkmbdhvu]$/i;
/** The selection colour, drawn over every row of a line. */
const SELECTION_FILL = 'rgba(81, 196, 161, 0.28)';

interface MenuState {
  primerId?: string;
  translation?: TranslationRow;
  x: number;
  y: number;
}

export default function SequenceView({
  doc, cutSites, selection, onSelect, tracks, toggleIndices, openTranslation, onDeleteTranslation, onShowPrimer, onDetachPrimer, showFrames = false,
  cursor = null, onPlaceCursor, onType, onDelete, onCreateAnnotation, onCreatePrimer, onMessage,
}: Props) {
  const config=workspace(s=>s.layout);
  const { ref, perLine, charWidth,zoom,controls } = useBasesPerLine();
  const input = useRef<HTMLTextAreaElement>(null);
  /** The fixed end of a selection being made, as a position between bases. */
  const anchor = useRef<number | null>(null);
  const dragging = useRef(false);
  const localSelection = useRef<Selection | null>(null);
  const selectHere = useCallback((range: Selection | null, extend = false) => {
    localSelection.current = onSelect(range, extend);
  }, [onSelect]);
  const revealAfterKey = useRef(false);
  const [focused, setFocused] = useState(false);
  /**
   * Bases typed but not yet put in. Typing gathers them and
   * Enter opens the box that confirms the insertion.
   */
  const [typed, setTyped] = useState('');
  const [action,setAction]=useState<CursorAction|null>(null);
  const [menu, setMenu] = useState<MenuState | null>(null);
  const length = doc.seq.length;
  const caret = cursor === null ? null : Math.max(0, Math.min(cursor, length));
  const editable = onType !== undefined;

  const lines = useMemo(() => {
    const out: number[] = [];
    for (let i = 0; i < length; i += perLine) out.push(i);
    if (out.length === 0) out.push(0);
    return out;
  }, [length, perLine]);

  const sitesByBase = useMemo(() => {
    const map = new Map<number, CutSite[]>();
    for (const site of cutSites) {
      const list = map.get(site.topCut);
      if (list) list.push(site);
      else map.set(site.topCut, [site]);
    }
    return map;
  }, [cutSites]);

  // Saved primers are drawn above the bases they anneal to.
  const primerDraws = usePrimerDraws(doc);

  const selected = useMemo(
    () => (selection ? subsequence(doc,selection.start,selection.end) : ''),
    [doc.seq, doc.topology, selection],
  );

  // The hidden text box holds the selected bases, already selected, so the
  // system's own copy and cut find them, as they would in a text editor.
  useEffect(() => {
    const box = input.current;
    if (!box) return;
    box.value = selected.length <= 2_000_000 ? selected : '';
    if (document.activeElement === box) box.setSelectionRange(0, box.value.length);
  }, [selected]);

  // Map, panel, palette and footer selections should reveal their start.
  // Local clicks and drags stay anchored where the user is working.
  useEffect(() => {
    if (!selection || localSelection.current === selection) return;
    anchor.current = selection.start;
    const first = Math.floor(selection.start / perLine) * perLine;
    ref.current?.querySelector(`[data-line="${first}"]`)?.scrollIntoView({ block: 'nearest' });
  }, [selection, perLine, ref]);

  // After moving with the keyboard, keep the cursor on screen.
  useEffect(() => {
    if (!revealAfterKey.current) return;
    revealAfterKey.current = false;
    const position = selection ? (anchor.current === selection.start ? selection.end : selection.start) : caret;
    if (position === null) return;
    const lineStart = Math.floor(Math.min(position, Math.max(0, length - 1)) / perLine) * perLine;
    const line = ref.current?.querySelector(`[data-line="${lineStart}"]`);
    line?.scrollIntoView({ block: 'nearest' });
  }, [selection, caret, perLine, length, ref]);

  /** Select from one position between bases to another, or place the cursor if they meet. */
  const span = useCallback((from: number, to: number) => {
    if (from === to) {
      if (onPlaceCursor) onPlaceCursor(to);
      else onSelect(null);
    } else {
      selectHere({ start: Math.min(from, to), end: Math.max(from, to), strand: 1 });
    }
  }, [onPlaceCursor, onSelect, selectHere]);

  /** The position between bases under the pointer, or null if it is not over a line. */
  const positionAt = useCallback((clientX: number, clientY: number, fallback?: Element | null): number | null => {
    const hit = document.elementFromPoint(clientX, clientY);
    const line = (hit?.closest('[data-line]') ?? fallback?.closest('[data-line]')) as HTMLElement | null;
    if (!line || !ref.current?.contains(line)) return null;
    const bases = line.querySelector('[data-bases]') as HTMLElement | null;
    if (!bases) return null;
    const lineStart = Number(line.dataset['line']);
    const count = Number(bases.dataset['bases']);
    const box = bases.getBoundingClientRect();
    const charWidth = count > 0 ? box.width / count : 1;
    const column = Math.round((clientX - box.left) / charWidth);
    return lineStart + Math.max(0, Math.min(count, column));
  }, [ref]);

  const focusInput = () => input.current?.focus({ preventScroll: true });

  const onMouseDown = (e: React.MouseEvent) => {
    if (e.button !== 0) return;
    // Clicking a feature bar or a primer arrow selects that annotation instead.
    if ((e.target as Element).closest('button, [data-annotation]')) return;
    const position = positionAt(e.clientX, e.clientY, e.target as Element);
    if (position === null) return;
    e.preventDefault();
    setMenu(null);
    focusInput();
    if (typed !== '') {
      clearTyped();
      onMessage?.('Nothing inserted.');
    }
    if (e.shiftKey && (selection || caret !== null)) {
      if (anchor.current === null || !(selection && (anchor.current === selection.start || anchor.current === selection.end))) {
        anchor.current = selection ? selection.start : caret;
      }
    } else {
      anchor.current = position;
    }
    dragging.current = true;
    span(anchor.current ?? position, position);
  };

  // Dragging carries on across lines, and scrolls the view near its edges.
  useEffect(() => {
    const move = (e: MouseEvent) => {
      if (!dragging.current || anchor.current === null) return;
      const box = ref.current?.getBoundingClientRect();
      if (box && ref.current) {
        if (e.clientY < box.top + 24) ref.current.scrollTop -= 18;
        else if (e.clientY > box.bottom - 24) ref.current.scrollTop += 18;
      }
      const position = positionAt(e.clientX, e.clientY);
      if (position !== null) span(anchor.current, position);
    };
    const up = () => { dragging.current = false; };
    window.addEventListener('mousemove', move);
    window.addEventListener('mouseup', up);
    return () => {
      window.removeEventListener('mousemove', move);
      window.removeEventListener('mouseup', up);
    };
  }, [positionAt, span, ref]);

  const copyText = (text: string, what: string) => {
    if (text === '') return;
    if(!navigator.clipboard)return onMessage?.('Clipboard unavailable.');
    void navigator.clipboard.writeText(text).then(()=>copied(text),()=>onMessage?.('Could not copy '+what+'.'));
  };

  const pasteText = (text: string) => {
    const { bases, rejected } = cleanPastedBases(text);
    if (rejected !== '') {
      onMessage?.(`Nothing pasted: the clipboard holds letters that are not bases (${rejected.slice(0, 12)}).`);
      return;
    }
    if (bases === '') return;
    onType?.(bases);
  };

  const clearTyped = () => setTyped('');

  const onKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    const mod = e.metaKey || e.ctrlKey;
    const key = e.key;
    if (mod) {
      const lower = key.toLowerCase();
      if (lower === 'a') {
        e.preventDefault();
        e.stopPropagation();
        anchor.current = 0;
        if (length > 0) onSelect({ start: 0, end: length, strand: 1 });
      } else if(lower==='x'){
        e.preventDefault();e.stopPropagation();
        if(selected&&editable)onDelete?.('cut');
      } else if (lower === 'c' || lower === 'v') {
        // The system's copy, cut and paste events do the work; keep the menu
        // shortcuts, which copy or open a dialog, from running as well.
        e.stopPropagation();
      }
      return;
    }

    if (key === 'Escape') {
      // Escape closes the right-click menu first, then drops what was typed,
      // and only then the selection.
      if (menu) {
        setMenu(null);
        return;
      }
      if (typed !== '') {
        clearTyped();
        onMessage?.('Nothing inserted.');
        return;
      }
      if (selection) onPlaceCursor?.(anchor.current === selection.start ? visibleEnd(selection.end,length) : selection.start);
      return;
    }
    if (key === 'Backspace' && typed !== '') {
      e.preventDefault();
      const left = typed.slice(0, -1);
      setTyped(left);
      onMessage?.(left === '' ? null : typingMessage(left));
      return;
    }
    if (key === 'Backspace' || key === 'Delete') {
      e.preventDefault();
      if (editable) onDelete?.(key === 'Backspace' ? 'backward' : 'forward');
      return;
    }
    if (key === 'Enter') {
      e.preventDefault();
      if (typed !== '') {
        onType?.(typed);
        clearTyped();
      }
      return;
    }

    if (typed !== '' && (key.startsWith('Arrow') || key === 'Home' || key === 'End')) {
      clearTyped();
      onMessage?.('Nothing inserted.');
    }

    const moves: Record<string, number> = {
      ArrowLeft: -1, ArrowRight: 1, ArrowUp: -perLine, ArrowDown: perLine,
    };
    if (key in moves || key === 'Home' || key === 'End') {
      e.preventDefault();
      revealAfterKey.current = true;
      const active = selection
        ? (anchor.current === selection.start ? selection.end : anchor.current === selection.end ? selection.start : selection.end)
        : (caret ?? 0);
      let next: number;
      if (key === 'Home') next = Math.floor(Math.max(0, active - (active === length ? 1 : 0)) / perLine) * perLine;
      else if (key === 'End') next = Math.min(length, (Math.floor(active / perLine) + 1) * perLine);
      else if (selection && !e.shiftKey) next = (moves[key] as number) < 0 ? selection.start : visibleEnd(selection.end,length);
      else next = active + (moves[key] as number);
      next = Math.max(0, Math.min(length, next));
      if (e.shiftKey) {
        if (!selection || (anchor.current !== selection.start && anchor.current !== selection.end)) {
          anchor.current = selection ? selection.start : active;
        }
        span(anchor.current ?? active, next);
      } else {
        anchor.current = next;
        span(next, next);
      }
      return;
    }

    if (key.length === 1 && !e.altKey) {
      e.preventDefault();
      if (!editable) return;
      if (TYPABLE.test(key)) {
        revealAfterKey.current = true;
        const base = key.toUpperCase() === 'U' ? 'T' : key.toUpperCase();
        const next = typed + base;
        setTyped(next);
        onMessage?.(typingMessage(next));
      } else if (key !== ' ') {
        onMessage?.(`"${key}" is not a base. Type A, C, G, T or an IUPAC code such as N.`);
      }
    }
  };

  const selectTrack = useCallback((range: Selection | null, event?: React.MouseEvent, translation?: TranslationRow) => {
    const context = event?.type === 'contextmenu' ? event : undefined;
    context?.preventDefault();
    context?.stopPropagation();
    const primerId = context && (context.target as Element).closest('[data-primer-id]')?.getAttribute('data-primer-id');
    setMenu(context ? { x: context.clientX, y: context.clientY, translation, primerId: primerId ?? undefined } : null);
    setTyped('');
    input.current?.focus({ preventScroll: true });
    selectHere(range, event?.type === 'click' && event.shiftKey);
    const span = localSelection.current;
    anchor.current = span && range ? (range.end < span.end ? span.end : span.start) : null;
  }, [selectHere]);

  // Preserve the first codon while Shift-click extends, shrinks or reverses a range.
  const codonAnchor = useRef<{ track: string; first: Selection; last: Selection } | null>(null);
  useLayoutEffect(() => {
    if (codonAnchor.current?.last !== selection) codonAnchor.current = null;
  }, [selection]);
  const selectCodon = useCallback((range: Selection, track: string, extend: boolean) => {
    const prior = codonAnchor.current;
    const first = extend && prior?.track === track ? prior.first : range;
    const last = { start: Math.min(first.start, range.start), end: Math.max(first.end, range.end), strand: range.strand };
    codonAnchor.current = { track, first, last };
    selectTrack(last);
    anchor.current = range.start < first.start ? first.end : first.start;
  }, [selectTrack]);

  function translationActions({feature:region,featureId}: TranslationRow) {
    const bases = doc.seq.slice(region.start, region.end);
    const oriented = region.strand === 1 ? bases : reverseComplement(bases);
    return [
      { label: tracks.indices ? 'Hide amino acid positions' : 'Show amino acid positions', run: toggleIndices },
      { label: 'Select full translation', run: () => selectTrack(region) },
      { label: 'Copy amino acids for this translation', run: () => copyText(translate(oriented), 'amino acids') },
      { label: 'Copy bases for this translation', run: () => copyText(oriented, 'translation bases') },
      { label: 'Create amino acid sequence…', run: () => { selectTrack(region); openTranslation(); } },
      { label: 'Delete translation', run: () => onDeleteTranslation(featureId) },
    ];
  }

  const onContextMenu = (e: React.MouseEvent) => {
    const position = positionAt(e.clientX, e.clientY, e.target as Element);
    if (position === null) return;
    e.preventDefault();
    focusInput();
    // Right-clicking inside the selection keeps it; anywhere else moves the cursor there.
    const inside = selectionPieces(selection,length).some(p=>position>=p.start && position<=p.end);
    if (!inside) {
      anchor.current = position;
      span(position, position);
    }
    setMenu({ x: e.clientX, y: e.clientY });
  };

  const pieces=selectionPieces(selection,length);
  const selectionName = selection
    ? `${doc.name} ${formatBases(selection.start + 1)}-${formatBases(visibleEnd(selection.end,length))}`
    : doc.name;

  return (
    <div className="relative flex h-full min-h-0 flex-col">
      <div className="flex items-center justify-between px-2 py-1">{controls}
        <SequenceTools doc={doc} pos={Math.max(0,Math.min(length-1,selection?.start??cursor??0))}/></div>
      <textarea
        ref={input}
        data-seq-editor="true"
        aria-label={`Bases of ${doc.name}`}
        className="pointer-events-none fixed left-0 top-0 h-px w-px opacity-0"
        spellCheck={false}
        autoComplete="off"
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        onKeyDown={onKeyDown}
        onChange={() => { /* typing is handled key by key */ }}
        onCopy={(e) => {
          e.preventDefault();
          if (selected === '') return;
          e.clipboardData.setData('text/plain', selected);
          copied(selected);
        }}
        onCut={(e) => {
          e.preventDefault();
          if (selected === '' || !editable) return;
          onDelete?.('cut');
        }}
        onPaste={(e) => {
          e.preventDefault();
          if (editable) pasteText(e.clipboardData.getData('text/plain'));
        }}
      />
      <div className="flex min-h-0 flex-1">
      <div
        ref={ref}
        style={{zoom}}
        className="seq-mono min-h-0 flex-1 cursor-text overflow-auto p-4 text-[12px] leading-[1.35] select-none"
        onMouseDown={onMouseDown}
        onContextMenu={onContextMenu}
        onWheel={() => setMenu(null)}
        onTouchMove={() => setMenu(null)}
      >
        {length === 0 && (
          <p className="mb-2 font-sans text-sm opacity-60">
            {`${doc.name} has no bases yet. Click below and type, or paste a sequence.`}
          </p>
        )}
        {lines.map((start) => {
          const width = Math.min(perLine, length - start);
          const end = start + width;
          const last = end >= length;
          const highlights=pieces.filter(p=>p.start<end && p.end>start)
            .map(p=>({from:Math.max(p.start,start),to:Math.min(p.end,end)}));
          const caretHere = !selection && caret !== null && caret >= start && (caret < end || (last && caret === end));
          return (
            <div key={start} data-line={start} style={{marginBottom:config.rowGap}} className="relative isolate">
              <LineContent
                doc={doc}
                start={start}
                width={width}
                charWidth={charWidth}
                sitesByBase={sitesByBase}
                primerDraws={primerDraws}
                tracks={tracks}
                showFrames={showFrames}
                onSelect={selectTrack}
                selectCodon={selectCodon}
              />
              {highlights.map(highlight=>(
                <div key={highlight.from}
                  className="pointer-events-none absolute inset-y-0"
                  data-selection-fill
                  style={{
                    left: `${(GUTTER + highlight.from - start) * charWidth}px`,
                    width: `${(highlight.to - highlight.from) * charWidth}px`,
                    background: SELECTION_FILL,
                  }}
                >
                  {selection && (['start','end'] as const).map(side => {
                    const left = side === 'start';
                    if (left ? highlight.from!==selection.start : highlight.to!==visibleEnd(selection.end,length)) return null;
                    return <span key={side} title={String(left?selection.start+1:visibleEnd(selection.end,length))} data-selection-edge={side}
                      className={`absolute inset-y-0 w-[2px] bg-teal ${left?'left-0':'right-0'}`}>
                      <span className="absolute top-0 h-[5px] w-[8px] left-1/2 -translate-x-1/2 pointer-events-auto cursor-ew-resize"
                        onMouseDown={e=>{
                          if(e.button!==0)return;
                          e.stopPropagation();
                          e.preventDefault();
                          focusInput();
                          anchor.current=left?selection.end:selection.start;
                          dragging.current=true;
                        }}/>
                    </span>;
                  })}
                </div>
              ))}
              {caretHere && (
                <div
                  className={`pointer-events-none absolute inset-y-0 w-[2px] -translate-x-px ${focused ? 'seq-caret bg-navy dark:bg-teal' : 'bg-current opacity-30'}`}
                  style={{ left: `${(GUTTER + (caret as number) - start) * charWidth}px` }}
                />
              )}
            </div>
          );
        })}
      </div>
      {config.mini&&<Navigator viewport={ref} perLine={perLine} doc={doc} selection={selection}
        place={pos=>{onSelect(null);onPlaceCursor?.(pos);}}/>}
      </div>
      {action && <CursorDialog doc={doc} action={action} close={()=>{
        revealAfterKey.current=true;
        setAction(null);
        requestAnimationFrame(focusInput);
      }}/>}
      {menu && (
        <SequenceMenu
          extraActions={menu.primerId
            ? [{ label: 'Show primer', run: () => onShowPrimer(menu.primerId!) },
               { label: 'Detach primer', run: () => onDetachPrimer(menu.primerId!) }]
            : menu.translation ? translationActions(menu.translation)
            : !selection && editable && caret!==null ? (['Re-index','Insert bases','Insert part'] as const).map(kind=>({
              label:kind,run:()=>setAction({kind,x:menu.x,y:menu.y,at:caret})
            })) : undefined}
          x={menu.x}
          y={menu.y}
          hasSelection={selection !== null}
          editable={editable}
          onClose={() => { setMenu(null); focusInput(); }}
          onCut={()=>onDelete?.('cut')}
          onCopy={() => copyText(selected, `${formatBases(selected.length)} bases`)}
          onCopySpecial={(form) => copyText(copySpecial(selected, form, selectionName), COPY_SPECIAL_LABELS[form].toLowerCase())}
          onPaste={async () => {
            try {
              const text = await navigator.clipboard.readText();
              pasteText(text);
            } catch {
              onMessage?.(`This window cannot read the clipboard directly. Press ${isMac() ? '\u2318' : 'Ctrl+'}V to paste.`);
            }
          }}
          onDelete={() => onDelete?.('backward')}
          onSelectAll={() => { anchor.current = 0; if (length > 0) onSelect({ start: 0, end: length, strand: 1 }); }}
          onCreateAnnotation={onCreateAnnotation}
          onCreatePrimer={onCreatePrimer}
        />
      )}
    </div>
  );
}

function typingMessage(bases: string): string {
  return `Typing ${bases} \u2014 press Enter to insert ${bases.length} base${bases.length === 1 ? '' : 's'}, Escape to drop them.`;
}

function isMac(): boolean {
  return typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform);
}

/**
 * Everything in one line except the selection and the cursor, which are laid
 * over it. Kept apart so dragging a selection does not redraw every base.
 */
const LineContent = memo(function LineContent({
  doc, start, width, charWidth, sitesByBase, primerDraws, tracks, showFrames, onSelect, selectCodon,
}: {
  doc: DnaSequence;
  charWidth: number;
  start: number;
  width: number;
  sitesByBase: Map<number, CutSite[]>;
  primerDraws: PrimerDraw[];
  tracks: Tracks;
  showFrames: boolean;
  selectCodon: (range: Selection, track: string, extend: boolean) => void;
  onSelect: (selection: Selection | null, event?: React.MouseEvent, translation?: TranslationRow) => void;
}) {
  const featuresFirst=workspace(s=>s.layout.featuresFirst);
  const chunk = doc.seq.slice(start, start + width);
  const translations = tracks.translations && !showFrames ? translationRows(doc, start, width)
    .filter(row=>!tracks.hiddenTranslations?.has('translation/'+doc.id+'/'+row.featureId)) : [];

  // Bases run as plain text, broken only where an enzyme cuts, so a long
  // sequence stays quick to draw.
  const pieces: Array<{ text: string; cuts?: CutSite[] }> = [];
  let from = 0;
  for (let k = 0; k < chunk.length; k++) {
    const cuts = sitesByBase.get(start + k);
    if (!cuts) continue;
    if (k > from) pieces.push({ text: chunk.slice(from, k) });
    pieces.push({ text: chunk.slice(k, k + 1), cuts });
    from = k + 1;
  }
  if (from < chunk.length) pieces.push({ text: chunk.slice(from) });

  return (
    <>
      {tracks.primers && <PrimerArrows strand={1} draws={primerDraws} start={start} width={width} charWidth={charWidth} onSelect={onSelect} />}
      <div className="flex">
        <span className="shrink-0 pr-3 text-right opacity-45" style={{ width: `${GUTTER}ch` }}>
          {tracks.axis && formatBases(start + 1)}
        </span>
        <span className="min-h-[1.35em] whitespace-pre" data-bases={chunk.length}>
          {pieces.map((piece, k) => (piece.cuts
            ? (
              <span key={k} className="shadow-[inset_1px_0_var(--color-coral)]" title={piece.cuts.map((c) => c.enzyme.name).join(', ')}>
                {piece.text}
              </span>
            )
            : piece.text))}
        </span>
      </div>
      {tracks.complement && <div className="flex opacity-45" data-complement>
        <span className="shrink-0" style={{ width: `${GUTTER}ch` }} />
        <span className="whitespace-pre">{doc.molecule==='rna' ? complement(chunk).replaceAll('T','U') : complement(chunk)}</span>
      </div>}
      {tracks.primers && <PrimerArrows strand={-1} draws={primerDraws} start={start} width={width} charWidth={charWidth} onSelect={onSelect} />}
      {showFrames && ([1, -1] as const).map(strand => FRAMES.map(frame => {
        const label = (strand === 1 ? '+' : '-') + (frame + 1);
        return (
          <div key={label} className="flex opacity-80">
            <span className="shrink-0 pr-3 text-right text-[10px] opacity-60" style={{ width: GUTTER * charWidth }}>
              {label}
            </span>
            <span className="relative whitespace-pre">
              {Array.from(frameRow(doc, start, width, frame, strand), (letter, i) => {
                if (letter === ' ') return letter;
                const marker = translationMarker(letter, 'frame');
                const range = { start: start + i - 1, end: start + i + 2, strand };
                return (
                  <button key={i} className="cursor-pointer hover:bg-teal/40 focus-visible:bg-teal/40"
                    style={marker?.style} title={marker?.description} aria-description={marker?.description}
                    aria-label={`Frame ${label}, ${letter}, bases ${range.start + 1}–${range.end}`}
                    onClick={e => selectCodon(range, `frame:${label}`, e.shiftKey)} onContextMenu={e => onSelect(range, e)}>
                    {letter}
                  </button>
                );
              })}
            </span>
          </div>
        );
      }))}
      {featuresFirst && tracks.annotations && <AnnotationLanes doc={doc} start={start} width={width} charWidth={charWidth} onSelect={onSelect} />}
      {translations.map((row) => (
        // Each residue is a coloured chevron over its own codon, pointing the
        // way the gene is read.
        <div
          key={row.featureId}
          className={tracks.indices ? "relative mt-0.5 h-[37px]" : "relative mt-0.5 h-[25px]"}
          style={{ marginLeft: `${GUTTER * charWidth}px` }}
          title={`Translation of ${row.name}`}
        >
          <button
            className="absolute right-full top-0 h-[14px] cursor-pointer truncate rounded px-1 text-right text-[10px] font-semibold leading-[14px] text-[#08796b] hover:bg-teal/15 dark:text-teal"
            style={{ width: GUTTER * charWidth - 3 }}
            title={`Select full translation of ${row.name} (${row.feature.start + 1}–${row.feature.end})`}
            aria-label={`Select full translation of ${row.name}`}
            onClick={e => onSelect(row.feature, e)}
            onContextMenu={e => onSelect(row.feature, e, row)}
          >{row.name}</button>
          <button data-translation-line={row.featureId}
            aria-label={'Translation annotation '+row.name}
            className="group absolute bottom-0 flex h-[11px] cursor-pointer items-center justify-center overflow-hidden whitespace-nowrap text-[9px] leading-[11px] text-emerald-900 dark:text-teal"
            style={{left:Math.max(0,row.feature.start-start)*charWidth,
              width:(Math.min(row.feature.end,start+width)-Math.max(row.feature.start,start))*charWidth}}
            onClick={e=>onSelect(row.feature,e)} onContextMenu={e=>onSelect(row.feature,e,row)}>
            <span aria-hidden className="absolute inset-x-0 h-[3px] rounded-full bg-teal/55 group-hover:bg-teal"/>
            <span className="relative max-w-[85%] truncate bg-white px-1 dark:bg-navy-700">
              {row.strand===-1?'← ':''}{row.name} · translation{row.strand===1?' →':''}
            </span>
          </button>
          {row.residues.map((residue) => {
            const range = { start: residue.from, end: residue.from + 3, strand: row.strand };
            const span = (residue.end - residue.start) * charWidth;
            const tip = Math.min(3.5, span * 0.3);
            const marker = translationMarker(residue.letter, residue.index);
            return (
              <span key={residue.start}>
                <button
                  aria-label={`${row.name}, ${residue.letter}${residue.index}, bases ${range.start + 1}–${range.end}`}
                  onClick={e => e.detail >= 2 && !e.shiftKey ? onSelect(row.feature) : selectCodon(range, row.featureId, e.shiftKey)}
                  onContextMenu={e => onSelect(range, e, row)}
                  className="absolute top-0 h-[14px] cursor-pointer text-center hover:brightness-90 focus-visible:brightness-75 text-[10px] leading-[14px] text-navy"
                  style={{
                    left: `${(residue.start - start) * charWidth}px`,
                    width: `${span}px`,
                    backgroundColor: residueColor(residue.letter),
                    ...marker?.style,
                    clipPath: row.strand === 1
                      ? `polygon(0 0, calc(100% - ${tip}px) 0, 100% 50%, calc(100% - ${tip}px) 100%, 0 100%)`
                      : `polygon(${tip}px 0, 100% 0, 100% 100%, ${tip}px 100%, 0 50%)`,
                  }}
                  aria-description={marker?.description}
                  title={`${marker?.description ?? residue.letter} at ${row.name}`}
                >
                  {residue.letter}
                </button>
                {tracks.indices && residue.index % 2 === 0 &&
                  residue.start <= residue.from + 1 && residue.end > residue.from + 1 && (
                  <button
                    className="absolute top-[14px] h-3 cursor-pointer text-center text-[9px] leading-3 tabular-nums opacity-65 hover:underline"
                    style={{ left: (residue.start - start) * charWidth, width: span }}
                    aria-label={`Select amino acid ${residue.index} of ${row.name}`}
                    onClick={e => selectCodon(range, row.featureId, e.shiftKey)}
                    onContextMenu={e => onSelect(range, e, row)}
                  >{residue.index}</button>
                )}
              </span>
            );
          })}
        </div>
      ))}
      {!featuresFirst && tracks.annotations && <AnnotationLanes doc={doc} start={start} width={width} charWidth={charWidth} onSelect={onSelect} />}
      {tracks.axis && width>0 && <div data-base-ruler aria-hidden="true"
        className="pointer-events-none relative mt-1 h-[19px] border-t border-current/60 text-[10px] tabular-nums"
        style={{marginLeft:GUTTER*charWidth,width:width*charWidth}}>
        {Array.from({length:Math.floor((start+width)/20)-Math.floor(start/20)},(_,i)=>{
          const position=(Math.floor(start/20)+i+1)*20;
          const x=(position-start-.5)*charWidth;
          return <span key={position} data-base-position={position} className="absolute top-0" style={{left:x}}>
            <span className="absolute -top-px h-[6px] border-l border-current/70"/>
            <span className="absolute top-[6px] -translate-x-1/2 whitespace-nowrap opacity-80"
              style={{left:Math.min(0,width*charWidth-x+22-formatBases(position).length*3.2)}}>{formatBases(position)}</span>
          </span>;
        })}
      </div>}
    </>
  );
});

/** The right-click menu over the bases. */
function SequenceMenu({
  extraActions, x, y, hasSelection, editable, onClose, onCut, onCopy, onCopySpecial, onPaste, onDelete, onSelectAll,
  onCreateAnnotation, onCreatePrimer,
}: {
  x: number;
  y: number;
  extraActions?: Array<{ label: string; run: () => void }>;
  hasSelection: boolean;
  editable: boolean;
  onClose: () => void;
  onCut: () => void;
  onCopy: () => void;
  onCopySpecial: (form: CopySpecial) => void;
  onPaste: () => void;
  onDelete: () => void;
  onSelectAll: () => void;
  onCreateAnnotation?: () => void;
  onCreatePrimer?: (strand: Strand) => void;
}) {
  const [open, setOpen] = useState<'copy' | 'primer' | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const [place, setPlace] = useState({ left: x, top: y });

  // Keep the menu inside the window.
  useLayoutEffect(() => {
    const rect = box.current?.getBoundingClientRect();
    if (!rect) return;
    setPlace({
      left: Math.max(4, Math.min(x, window.innerWidth - rect.width - 4)),
      top: Math.max(4, Math.min(y, window.innerHeight - rect.height - 4)),
    });
  }, [x, y]);

  useEffect(() => {
    const away = (e: MouseEvent) => { if (!box.current?.contains(e.target as Node)) onClose(); };
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('mousedown', away);
    window.addEventListener('keydown', key);
    return () => {
      window.removeEventListener('mousedown', away);
      window.removeEventListener('keydown', key);
    };
  }, [onClose]);

  const run = (action: () => void) => () => { action(); onClose(); };
  const item = 'flex w-full items-center justify-between gap-6 px-3 py-1 text-left hover:bg-teal/15 disabled:opacity-40 disabled:hover:bg-transparent';
  const separator = <div className="my-1 border-t border-current/10" />;
  const submenu = 'absolute left-full top-0 -ml-1 min-w-[210px] rounded border border-current/15 bg-white py-1 shadow-lg dark:bg-[#141c30]';

  return (
    <div
      ref={box}
      role="menu"
      aria-label="Sequence"
      className="fixed z-50 min-w-[200px] rounded border border-current/15 bg-white py-1 font-sans text-[12px] shadow-lg dark:bg-[#141c30]"
      style={place}
      onContextMenu={(e) => e.preventDefault()}
    >
      {extraActions && <>
        {extraActions.map(action => (
          <button key={action.label} role="menuitem" className={item} onClick={run(action.run)}
            onMouseEnter={() => setOpen(null)}>{action.label}</button>
        ))}
        {separator}
      </>}
      <button role="menuitem" className={item} disabled={!hasSelection || !editable} onClick={run(onCut)} onMouseEnter={() => setOpen(null)}>
        Cut<Shortcut keys="X" />
      </button>
      <button role="menuitem" className={item} disabled={!hasSelection} onClick={run(onCopy)} onMouseEnter={() => setOpen(null)}>
        Copy<Shortcut keys="C" />
      </button>
      <div className="relative" onMouseEnter={() => setOpen('copy')}>
        <button
          role="menuitem"
          aria-haspopup="menu"
          aria-expanded={open === 'copy'}
          className={item}
          disabled={!hasSelection}
          onClick={() => setOpen(open === 'copy' ? null : 'copy')}
        >
          Copy special<span aria-hidden>{'\u203A'}</span>
        </button>
        {open === 'copy' && hasSelection && (
          <div role="menu" aria-label="Copy special" className={submenu}>
            {(Object.keys(COPY_SPECIAL_LABELS) as CopySpecial[]).map((form) => (
              <button key={form} role="menuitem" className={item} onClick={run(() => onCopySpecial(form))}>
                {COPY_SPECIAL_LABELS[form]}
              </button>
            ))}
          </div>
        )}
      </div>
      <button role="menuitem" className={item} disabled={!editable} onClick={run(onPaste)} onMouseEnter={() => setOpen(null)}>
        Paste<Shortcut keys="V" />
      </button>
      <button role="menuitem" className={item} disabled={!hasSelection || !editable} onClick={run(onDelete)} onMouseEnter={() => setOpen(null)}>
        Delete bases…
      </button>
      <button role="menuitem" className={item} onClick={run(onSelectAll)} onMouseEnter={() => setOpen(null)}>
        Select all<Shortcut keys="A" />
      </button>
      {(onCreateAnnotation || onCreatePrimer) && separator}
      {onCreateAnnotation && (
        <button role="menuitem" className={item} disabled={!hasSelection} onClick={run(onCreateAnnotation)} onMouseEnter={() => setOpen(null)}>
          Create annotation
        </button>
      )}
      {onCreatePrimer && (
        <div className="relative" onMouseEnter={() => setOpen('primer')}>
          <button
            role="menuitem"
            aria-haspopup="menu"
            aria-expanded={open === 'primer'}
            className={item}
            disabled={!hasSelection}
            onClick={() => setOpen(open === 'primer' ? null : 'primer')}
          >
            Create primer<span aria-hidden>{'\u203A'}</span>
          </button>
          {open === 'primer' && hasSelection && (
            <div role="menu" aria-label="Create primer" className={submenu}>
              <button role="menuitem" className={item} onClick={run(() => onCreatePrimer(1))}>Forward primer</button>
              <button role="menuitem" className={item} onClick={run(() => onCreatePrimer(-1))}>Reverse primer</button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function Shortcut({ keys }: { keys: string }) {
  return <span className="opacity-45">{isMac() ? `\u2318${keys}` : `Ctrl+${keys}`}</span>;
}

/**
 * How many bases fit on one line. The view fills the window: the number is
 * recalculated whenever the window changes size, and rounded down to a multiple
 * of ten so the base numbers stay easy to count.
 */
function useBasesPerLine() {
  const ref = useRef<HTMLDivElement>(null);
  const {zoom,controls}=useZoom(ref,'sequenceZoom');
  const [perLine, setPerLine] = useState(60);
  const [charWidth, setCharWidth] = useState(7.2);

  useLayoutEffect(() => {
    const node = ref.current;
    if (!node) return;

    const measure = () => {
      // One character of the monospaced face, measured rather than assumed, so a
      // different font or zoom level still lines the bases up with the bars.
      const probe = document.createElement('span');
      probe.className = 'seq-mono';
      probe.style.cssText = 'position:absolute;visibility:hidden;white-space:pre;font-size:12px';
      probe.textContent = 'M'.repeat(100);
      node.appendChild(probe);
      const measured = probe.getBoundingClientRect().width / (100*zoom);
      node.removeChild(probe);
      if (!measured) return;
      setCharWidth(measured);

      const style = getComputedStyle(node);
      const inner = node.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
      // Two characters of slack keeps the last base clear of the scroll bar.
      const fits = Math.floor(inner / measured) - GUTTER - 2;
      setPerLine(Math.max(MIN_PER_LINE, Math.floor(fits / 10) * 10));
    };

    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    return () => observer.disconnect();
  }, [zoom]);

  return { ref, perLine, charWidth,zoom,controls };
}

interface Band {
  id: string;
  name: string;
  color: string;
  start: number;
  end: number;
  strand: Strand;
  original?: Selection;
  kind: 'feature' | 'primer';
  title: string;
}

/** A primer drawn where it binds: the arrow, its tail, and its mismatches. */
interface PrimerDraw {
  id:string;
  primerId:string;
  title:string;
  strand:Strand;
  selection:Selection;
  left:number;
  letters:string;
  overhang:string;
  marks:('paired'|'tail'|'mismatch')[];
  head:boolean;
}

// Split a circular placement at the origin. Each visible letter has exactly
// one template column. Bases outside a linear record go on a separate line.
function usePrimerDraws(doc:DnaSequence):PrimerDraw[] {
  return useMemo(()=>{
    const n=doc.seq.length;
    const draws:PrimerDraw[]=[];
    if(!n)return draws;
    for(const [i,b] of displaySites(doc).entries()){
      const primer=doc.primers.find(p=>p.id===b.primerId);
      if(!primer)continue;
      const reverse=b.strand===-1;
      const tail=Math.max(b.overhang,primer.overhang??0);
      const mismatches=new Set(b.mismatchPositions);
      const seq=primer.sequence.slice(b.overhang).toLowerCase();
      const text=reverse?[...seq].reverse().join(''):seq;
      const start=reverse?b.start:b.start-b.tail.length+b.overhang;
      const selection={start:b.start,end:b.end>b.start?b.end:n,strand:b.strand};
      for(let offset=0;offset<text.length;){
        const left=((start+offset)%n+n)%n;
        const letters=text.slice(offset,offset+n-left);
        const first=offset===0,last=offset+letters.length===text.length;
        const marks=Array.from(letters,(_,j):PrimerDraw['marks'][number]=>{
          const index=b.overhang+(reverse?text.length-1-offset-j:offset+j);
          if(index<tail)return 'tail';
          return mismatches.has(left+j)?'mismatch':'paired';
        });
        draws.push({id:primer.id+'-'+i+'-'+offset,primerId:primer.id,selection,
          title:primer.name+' · '+describeBinding(b),strand:b.strand,left,letters,marks,
          head:reverse?first:last,
          overhang:(reverse?last:first)?primer.sequence.slice(0,b.overhang).toLowerCase():''});
        offset+=letters.length;
      }
    }
    return draws;
  },[doc]);
}

function PrimerArrows({ draws, start, width, charWidth, onSelect, strand }: {
  draws:PrimerDraw[]; start:number; width:number; charWidth:number; strand:Strand;
  onSelect:(selection:Selection|null,event?:React.MouseEvent)=>void;
}) {
  const end=start+width;
  const reverse=strand===-1;
  const [expanded,setExpanded]=useState(false);
  const rows:PrimerDraw[][]=[];
  for(const d of draws){
    if(d.strand!==strand || d.left>=end || d.left+d.letters.length<=start)continue;
    const row=rows.find(list=>list.every(other=>!other.overhang && !d.overhang &&
      (other.left+other.letters.length<d.left || d.left+d.letters.length<other.left)));
    if(row)row.push(d);else rows.push([d]);
  }
  if(!rows.length)return null;
  const lineWidth=width*charWidth;
  let height=0;
  const dense=rows.length>3;
  const remaining=rows.slice(2).reduce((count,row)=>count+row.length,0);
  const content=(dense&&!expanded?rows.slice(0,2):rows).map(row=>{
    const extra=row[0]!.overhang;
    const top=height;
    const extraLines=Math.ceil(extra.length/width);
    height+=27+extraLines*16;
    const y=top+(reverse?1:9+extraLines*16);
    return row.map(d=>{
      const from=Math.max(start,d.left),to=Math.min(end,d.left+d.letters.length);
      const x=(from-start)*charWidth;
      const a=from-d.left, z=to-d.left;
      const marks=d.marks.slice(a,z);
      const head=d.head&&(reverse?a===0:z===d.letters.length);
      const stroke=reverse?'#bd8068':'#b0a457';
      const fill=reverse?'#ffcfb5':'#f8ec9c';
      const pick=(e:React.MouseEvent)=>onSelect(d.selection,e);
      return <g key={d.id} data-annotation data-primer-id={d.primerId} data-site-start={d.selection.start} data-site-end={d.selection.end} data-strand={strand} aria-label={d.title} className="cursor-pointer"
        onClick={pick} onContextMenu={pick}>
        <desc>{d.title}</desc>
        <rect x={x} y={y-1} width={marks.length*charWidth} height={18} fill="transparent"/>
        {marks.map((mark,j)=>{
          if(mark!=='paired'||marks[j-1]==='paired')return null;
          let k=j+1;
          while(marks[k]==='paired')k++;
          return <rect key={j} x={x+j*charWidth} y={y} width={(k-j)*charWidth} height={16}
            fill={fill} fillOpacity=".22" stroke={stroke} strokeWidth=".85"/>;
        })}
        {head && <polyline points={reverse
          ? x+','+(y+16)+' '+(x+13)+','+(y+22)+' '+(x+13)+','+(y+19)+' '+(x+6)+','+(y+16)
          : (x+marks.length*charWidth)+','+y+' '+(x+marks.length*charWidth-13)+','+(y-6)+' '+(x+marks.length*charWidth-13)+','+(y-3)+' '+(x+marks.length*charWidth-6)+','+y}
          stroke={stroke} fill={fill} fillOpacity=".25"/>}
        {marks.map((mark,j)=><text key={'b'+j} data-pairing={mark} x={x+(j+.5)*charWidth} y={y+12}
          textAnchor="middle" fill="currentColor" className={mark==='mismatch'?'fill-red-700 dark:fill-red-400':''}
          opacity={mark==='tail'?.65:1}>{d.letters[a+j]}</text>)}
        {Array.from({length:extraLines},(_,j)=>{
          const text=extra.slice(j*width,(j+1)*width);
          return <text key={'tail'+j} data-pairing="tail" x={reverse?lineWidth:0} textAnchor={reverse?'end':'start'}
            y={reverse?y+32+j*16:top+12+j*16} fill="currentColor" opacity=".65">
            {reverse?[...text].reverse().join(''):text}
          </text>;
        })}
      </g>;
    });
  });
  const toggle=dense&&<button className="block text-[11px] text-teal hover:underline"
    style={{marginLeft:GUTTER*charWidth}} aria-expanded={expanded} onClick={()=>setExpanded(!expanded)}>
    {expanded?'Collapse primer rows':'+ '+remaining+' more primers'} {expanded?'▴':'▾'}
  </button>;
  return <>{!reverse&&toggle}
    <svg width={lineWidth} height={height} style={{marginLeft:GUTTER*charWidth}} role="img" aria-label="Primers">{content}</svg>
    {reverse&&toggle}</>;
}

/**
 * The annotations under one line of bases: a coloured bar for each feature,
 * carrying its name, pointed at the end it runs towards. Bars that would
 * overlap are stacked on separate rows. Primers are drawn above the bases
 * instead, as arrows.
 */
function AnnotationLanes({ doc, start, width, charWidth, onSelect }: {
  doc: DnaSequence;
  start: number;
  width: number;
  /** Bars are placed in pixels: a `ch` here would be the label's own smaller font. */
  charWidth: number;
  onSelect: (selection: Selection | null, event?: React.MouseEvent) => void;
}) {
  const end = start + width;

  const bands: Band[] = useMemo(() => {
    const fromFeatures = doc.features.map((f: Feature): Band => ({
      id: f.id,
      name: f.name,
      color: featureColor(f),
      start: f.start,
      end: f.end,
      strand: f.strand,
      original: {start:f.start,end:f.end,strand:f.strand},
      kind: 'feature',
      title: `${f.name} · ${f.type} · ${formatBases(f.start + 1)}–${formatBases(f.end>doc.seq.length?f.end-doc.seq.length:f.end)}`,
    }));
    return fromFeatures
      .flatMap(b=>b.end>doc.seq.length?[b,{...b,id:b.id+'-origin',start:b.start-doc.seq.length,end:b.end-doc.seq.length}]:[b])
      .filter((b) => b.start < end && b.end > start)
      .sort((a, b) => a.start - b.start || b.end - a.end);
  }, [doc.features, doc.seq.length, start, end]);

  // Pack the bars into as few rows as possible, sharing rows at adjacent half-open boundaries.
  const rows = useMemo(() => {
    const out: Band[][] = [];
    for (const band of bands) {
      const from = Math.max(band.start, start);
      const row = out.find((r) => r.every((other) => Math.max(other.start, start) >= Math.min(band.end, end) || Math.min(other.end, end) <= from));
      if (row) row.push(band);
      else out.push([band]);
    }
    return out;
  }, [bands, start, end]);

  if (rows.length === 0) return null;

  return (
    <div className="mt-1" style={{ marginLeft: `${GUTTER * charWidth}px` }}>
      {rows.map((row, r) => (
        <div key={r} className="relative h-[15px]">
          {row.map((band) => {
            const from = Math.max(band.start, start) - start;
            const to = Math.min(band.end, end) - start;
            const span = to - from;
            // The point is drawn only on the end where the annotation really stops.
            const pointsRight = band.strand === 1 && band.end <= end;
            const pointsLeft = band.strand === -1 && band.start >= start;
            // The point is as wide as a base, so it never eats the bar on a short feature.
            const tip = Math.min(charWidth * 0.7, span * charWidth * 0.35);
            const clip = pointsRight
              ? `polygon(0 0, calc(100% - ${tip}px) 0, 100% 50%, calc(100% - ${tip}px) 100%, 0 100%)`
              : pointsLeft
                ? `polygon(${tip}px 0, 100% 0, 100% 100%, ${tip}px 100%, 0 50%)`
                : undefined;
            return (
              <button
                key={band.id}
                className="absolute top-0 h-[13px] overflow-hidden rounded-[2px] text-left text-[10px] leading-[13px] text-white"
                style={{
                  left: `${from * charWidth}px`,
                  width: `${span * charWidth}px`,
                  backgroundColor: band.color,
                  color:labelInk(band.color),
                  clipPath: clip,
                  opacity: band.kind === 'primer' ? 0.85 : 1,
                  paddingLeft: pointsLeft ? `${tip + 3}px` : '3px',
                  paddingRight: pointsRight ? `${tip + 3}px` : '3px',
                }}
                title={band.title}
                onClick={e => onSelect(band.original ?? { start: band.start, end: band.end, strand: band.strand }, e)}
                onContextMenu={e => onSelect(band.original ?? { start: band.start, end: band.end, strand: band.strand }, e)}
              >
                <span className="whitespace-nowrap">{band.name}</span>
              </button>
            );
          })}
        </div>
      ))}
    </div>
  );
}

interface TranslationRow {
  feature: Selection;
  featureId: string;
  name: string;
  strand: Strand;
  /** One entry per codon that shows on this line, clipped to it. */
  residues: Array<{ from: number; index: number; start: number; end: number; letter: string }>;
}

export const CODING_TYPES = new Set(['CDS', 'gene', 'mat_peptide', 'sig_peptide']);

/**
 * Translate each coding feature in its own reading frame, so the letters line
 * up with the codons rather than with an arbitrary frame of the whole file.
 */
export function translationRows(doc: DnaSequence, lineStart: number, width: number): TranslationRow[] {
  const lineEnd = lineStart + width;
  const rows: TranslationRow[] = [];

  for (const f of doc.features) {
    if (f.translationDeleted || !CODING_TYPES.has(f.type)) continue;
    if (f.start >= lineEnd || f.end <= lineStart) continue;

    const region = doc.seq.slice(f.start, f.end);
    const protein = translate(f.strand === 1 ? region : reverseComplement(region));
    const residues: TranslationRow['residues'] = [];

    for (let codon = 0; codon < protein.length; codon++) {
      // The three bases this residue is read from, in template coordinates.
      const from = f.strand === 1 ? f.start + codon * 3 : f.end - (codon + 1) * 3;
      const to = from + 3;
      const start = Math.max(from, lineStart);
      const end = Math.min(to, lineEnd);
      if (end > start) residues.push({ from, index: codon + 1, start, end, letter: protein[codon] as string });
    }

    if (residues.length > 0) rows.push({ feature: { start: f.start, end: f.end, strand: f.strand }, featureId: f.id, name: f.name, strand: f.strand, residues });
  }
  return rows;
}
