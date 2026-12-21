import {layout,workspace} from './Workspace';
import {useEffect,useRef,useState,type ReactNode} from 'react';
import {create} from 'zustand';
import {useStore} from '../state/store';
import {defaultTracks,labels,type Track} from '../state/tracks';
import type {SearchMode} from '../core/search';

const key='ligate.preferences.v1';
const defaults={
  hints:true, delay:300, preview:true, shortcuts:true,
  search:'All' as SearchMode, currentFile:false, dates:true
};
const modes:SearchMode[]=['All','Files','Features','Bases'];
const delays=[250,300,500,1000,1500,2000];
const displayKeys=['linearSplit','showEnzymes','onlyUniqueCutters','showFrames'] as const;
const trackKeys=Object.keys(defaultTracks) as Track[];
function restore(){
  const prefs={...defaults};
  try{
    const data=JSON.parse(localStorage.getItem(key)??'null');
    if(!data)return prefs;
    for(const name of ['hints','preview','shortcuts','currentFile','dates'] as const)
      if(typeof data[name]==='boolean')prefs[name]=data[name];
    if(modes.includes(data.search))prefs.search=data.search;
    if(delays.includes(data.delay) && (data.delay!==1000 || data.hintVersion===2))prefs.delay=data.delay;
    const tracks={...defaultTracks};
    for(const name of trackKeys)if(typeof data.tracks?.[name]==='boolean')tracks[name]=data.tracks[name];
    const display=Object.fromEntries(displayKeys.filter(k=>typeof data[k]==='boolean').map(k=>[k,data[k]]));
    useStore.setState({...display,theme:data.theme==='dark'?'dark':'light',tracks});
  }catch{ /* Storage may be disabled. */ }
  return prefs;
}
export const usePreferences=create<typeof defaults>(()=>restore());
const sections=['General','Sequence','Maps','Search','Shortcuts'];
const row='flex min-h-10 items-center justify-between gap-4 border-b border-current/10 py-2';
const select='rounded border border-current/20 bg-transparent px-2 py-1 disabled:opacity-40';
function toggle(label:string,checked:boolean,onChange:()=>void,disabled=false){
  return <label className={row+' has-disabled:opacity-50'}>{label}
    <input type="checkbox" className="size-4 accent-teal" checked={checked} disabled={disabled} onChange={onChange}/></label>;
}

export function Settings({children}:{children:ReactNode}){
  const dialog=useRef<HTMLDialogElement>(null);
  const [section,setSection]=useState('General');
  const [error,setError]=useState(false);
  useEffect(()=>{
    function open(e:Event){
      if(document.querySelector('[role="dialog"],dialog[open]'))return;
      setSection((e as CustomEvent<string>).detail);
      dialog.current?.showModal();
    }
    window.addEventListener('ligate-settings',open);
    return ()=>window.removeEventListener('ligate-settings',open);
  },[]);
  const config=workspace(s=>s.layout);
  const prefs=usePreferences();
  const state=useStore();
  useEffect(()=>{
    const {tracks,theme,showFrames,onlyUniqueCutters,showEnzymes,linearSplit}=useStore.getState();
    try{
      localStorage.setItem(key,JSON.stringify({...prefs,hintVersion:2,tracks,theme,showFrames,onlyUniqueCutters,showEnzymes,linearSplit}));
      setError(false);
    }catch{setError(true);}
  },[prefs,state.tracks,state.theme,state.showFrames,state.onlyUniqueCutters,state.showEnzymes,state.linearSplit]);
  const track=(name:Track,disabled=false)=>toggle(labels[name],state.tracks[name],()=>state.toggleTrack(name),disabled);
  return <>
    <button aria-label="Settings" title="Settings" className="p-1 text-base" onClick={()=>{setSection('General');dialog.current?.showModal();}}><svg aria-hidden width="17" height="17" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="1.75" fill="none"><path d="M3 7h6m4 0h8M3 17h10m4 0h4"/><circle cx="11" cy="7" r="2"/><circle cx="15" cy="17" r="2"/></svg></button>
    <dialog ref={dialog} aria-label="Settings" className="m-auto w-[min(620px,94vw)] overflow-hidden rounded-xl bg-white text-[13px] text-navy shadow-xl backdrop:bg-black/30 dark:bg-navy-700 dark:text-white dark:[color-scheme:dark]">
      <header className="flex items-center justify-between border-b border-current/10 px-5 py-3">
        <h2 className="text-base font-semibold">Settings</h2>
        <button className="px-2 text-lg" aria-label="Close settings" onClick={()=>dialog.current?.close()}>×</button>
      </header>
      <div className="flex h-[min(440px,70vh)] flex-col sm:flex-row">
        <nav aria-label="Settings categories" className="flex shrink-0 overflow-auto bg-current/5 p-2 sm:w-36 sm:flex-col">
          {sections.map(name=><button key={name} aria-pressed={section===name} className="rounded px-3 py-2 text-left hover:bg-current/5 aria-pressed:bg-teal/15 aria-pressed:font-semibold" onClick={()=>setSection(name)}>{name}</button>)}
        </nav>
        <section key={section} className="min-h-0 flex-1 overflow-auto px-5 py-3">
          {section==='General'&&<>
            {toggle('Compact layout',config.compact,()=>layout({compact:!config.compact}))}
            {toggle('Show inspector shortcuts',!config.collapseTools,()=>layout({collapseTools:!config.collapseTools}))}
            {toggle('Dark mode',state.theme==='dark',state.toggleTheme)}
            {toggle('Show icon labels on hover',prefs.hints,()=>usePreferences.setState({hints:!prefs.hints}))}
            <label className={row}>Hover delay<select className={select} disabled={!prefs.hints} value={prefs.delay} onChange={e=>usePreferences.setState({delay:Number(e.target.value)})}>
              {delays.map(ms=><option key={ms} value={ms}>{ms/1000} {ms===1000?'second':'seconds'}</option>)}
            </select></label>
            {toggle('Show copied sequence preview',prefs.preview,()=>usePreferences.setState({preview:!prefs.preview}))}
            {toggle('Show dates in primer repositories',prefs.dates,()=>usePreferences.setState({dates:!prefs.dates}))}
            <h3 className="mb-3 mt-5 font-semibold">Saving</h3>{children}
          </>}
          {section==='Sequence'&&<>
            {track('annotations')}{track('primers')}{track('complement')}{track('axis')}
            {track('translations',state.showFrames)}{track('indices',state.showFrames||!state.tracks.translations)}
            {toggle('Six reading frames',state.showFrames,state.toggleShowFrames)}
          </>}
          {section==='Maps'&&<>
            <label className={row}>Split view map<select className={select} value={state.linearSplit?'linear':'plasmid'} onChange={e=>state.setDisplay({linearSplit:e.target.value==='linear'})}>
              <option value="plasmid">Plasmid</option><option value="linear">Linear</option>
            </select></label>
            {track('mapAnnotations')}{track('mapLabels',!state.tracks.mapAnnotations)}{track('mapPrimers')}
            {toggle('Show cut sites',state.showEnzymes,state.toggleShowEnzymes)}
            {toggle('Unique cutters only',state.onlyUniqueCutters,state.toggleUniqueCutters,!state.showEnzymes)}
          </>}
          {section==='Search'&&<>
            <label className={row}>Default search level<select className={select} value={prefs.search} onChange={e=>usePreferences.setState({search:e.target.value as SearchMode})}>
              {modes.map(m=><option key={m}>{m}</option>)}
            </select></label>
            {toggle('Start in the current file',prefs.currentFile,()=>usePreferences.setState({currentFile:!prefs.currentFile}))}
            <p className="mt-3 opacity-65">Applies the next time you open Search.</p>
          </>}
          {section==='Shortcuts'&&<>
            {toggle('Option / Alt shortcuts',prefs.shortcuts,()=>usePreferences.setState({shortcuts:!prefs.shortcuts}))}
            {['Search','Copy selection','Cut selection','Paste bases'].map((label,i)=><div key={label} className={row}>{label}<kbd>Option / Alt + {'FCXV'[i]}</kbd></div>)}
            <p className="mt-3 opacity-65">Command and Ctrl shortcuts stay available.</p>
          </>}
          {error&&<p role="alert">Preferences apply only to this session.</p>}
        </section>
      </div>
    </dialog>
  </>;
}
