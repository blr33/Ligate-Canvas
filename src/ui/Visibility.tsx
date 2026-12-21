import { useEffect, useRef, useState } from 'react';
import type { ViewTab } from '../state/store';

import {labels,type Track,type Tracks} from '../state/tracks';
export type {Tracks,Track} from '../state/tracks';

interface Props {
  view: ViewTab;
  tracks: Tracks;
  toggle: (key: Track) => void;
  linear: boolean;
  setLinear: (value: boolean) => void;
  cuts: boolean;
  toggleCuts: () => void;
  frames: boolean;
  toggleFrames: () => void;
}

export default function Visibility({ view, tracks, toggle, linear, setLinear, cuts, toggleCuts, frames, toggleFrames }: Props) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!open) return;
    function outside(e: PointerEvent) {
      if (!box.current?.contains(e.target as Node)) setOpen(false);
    }
    function escape(e: KeyboardEvent) {
      if (e.key === 'Escape') { setOpen(false); trigger.current?.focus(); }
    }
    document.addEventListener('pointerdown', outside);
    document.addEventListener('keydown', escape);
    return () => {
      document.removeEventListener('pointerdown', outside);
      document.removeEventListener('keydown', escape);
    };
  }, [open]);

  function option(label: string, checked: boolean, change: () => void, disabled = false) {
    return <label className="flex cursor-pointer items-center justify-between gap-4 rounded px-2 py-1 hover:bg-current/5 has-disabled:opacity-40">
      {label}
      <input type="checkbox" className="accent-teal" checked={checked} disabled={disabled} onChange={change}/>
    </label>;
  }
  function track(key: Track, disabled = false) {
    return option(labels[key], tracks[key], () => toggle(key), disabled);
  }
  const isLinear = view === 'linear' || (view === 'split' && linear);
  return <div ref={box} className="relative ml-auto text-xs">
    <button ref={trigger} className="rounded border border-current/15 px-2 py-1 hover:bg-current/5"
      aria-expanded={open} aria-label="Visibility options" onClick={() => setOpen(!open)}>Visibility ▾</button>
    {open && <div role="group" aria-label="Visible tracks" className="absolute right-0 top-full z-50 mt-1 max-h-[65vh] w-56 overflow-auto rounded-lg border border-current/15 bg-white p-2 shadow-lg dark:bg-navy-700">
      {option('Cut sites', cuts, toggleCuts)}{track('axis')}
      {(view === 'sequence' || view === 'split') && <fieldset className="mt-2">
        <legend className="px-2 py-1 font-semibold opacity-60">Sequence</legend>
        {track('annotations')}{track('primers')}{track('complement')}
        {track('translations', frames)}{track('indices', frames || !tracks.translations)}
        {option('Six reading frames', frames, toggleFrames)}
      </fieldset>}
      {view !== 'sequence' && <fieldset className="mt-2">
        <legend className="px-2 py-1 font-semibold opacity-60">Map</legend>
        {view === 'split' && <select aria-label="Split map type" className="mb-1 w-full rounded border border-current/20 p-1"
          value={linear ? 'linear' : 'plasmid'} onChange={e => setLinear(e.target.value === 'linear')}>
          <option value="plasmid">Plasmid</option><option value="linear">Linear map</option>
        </select>}
        {track('mapAnnotations')}
        {isLinear ? track('mapPrimers') : track('mapLabels', !tracks.mapAnnotations)}
      </fieldset>}
    </div>}
  </div>;
}
