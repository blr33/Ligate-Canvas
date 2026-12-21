import {isPrimerAnnotation} from './annotationDisplay';
import {PrimerLocation} from './RepositoryContext';
import { useMemo, useState } from 'react';
import type { CutSite } from '../core/enzymes';
import { groupByEnzyme, overhangKind } from '../core/enzymes';
import {meltingTemp} from '../core/primers';
import {displaySites,type DisplaySite} from './primerSites';
import { gcContent, subsequence } from '../core/sequence';
import {EditAnnotation} from './EditAnnotation';
import type { DnaSequence,Feature } from '../core/types';
import { featureColor } from '../core/types';
import Modal from './Modal';
import {newId} from '../core/sequence';
import {useStore,type Selection} from '../state/store';
import { CODING_TYPES } from './SequenceView';
import { formatBases } from './geometry';

const th = 'px-3 py-1.5 text-left font-medium opacity-60 border-b border-current/15';
const td = 'px-3 py-1.5 border-b border-current/10';

interface Common {
  doc: DnaSequence;
  onSelect: (selection: Selection | null, extend?: boolean) => void;
}

export function EnzymesTable({ doc, cutSites, onlyUniqueCutters, onSelect }: Common & {
  cutSites: CutSite[];
  onlyUniqueCutters: boolean;
}) {
  const rows = useMemo(() => {
    const grouped = [...groupByEnzyme(cutSites).entries()]
      .filter(([, list]) => !onlyUniqueCutters || list.length === 1)
      .sort(([a], [b]) => a.localeCompare(b));
    return grouped;
  }, [cutSites, onlyUniqueCutters]);

  if (rows.length === 0) {
    return <Empty>No enzyme sites to show. Try turning off “unique cutters only”.</Empty>;
  }

  return (
    <Scroll>
      <table className="w-full text-[12px]">
        <thead>
          <tr>
            <th className={th}>Enzyme</th>
            <th className={th}>Site</th>
            <th className={th}>Ends</th>
            <th className={th}>Cuts</th>
            <th className={th}>Positions</th>
            <th className={th}>Suppliers</th>
          </tr>
        </thead>
        <tbody>
          {rows.map(([name, list]) => {
            const first = list[0] as CutSite;
            return (
              <tr key={name} className="hover:bg-current/5">
                <td className={`${td} font-medium`}>{name}</td>
                <td className={`${td} seq-mono`}>{first.enzyme.site}</td>
                <td className={td}>{overhangKind(first.enzyme)}</td>
                <td className={td}>{list.length}</td>
                <td className={td}>
                  {list.slice(0, 6).map((site) => (
                    <button
                      key={site.topCut}
                      className="mr-2 underline decoration-dotted underline-offset-2 hover:text-teal"
                      onClick={e => onSelect({ start: site.siteStart, end: Math.min(doc.seq.length, site.siteStart + site.enzyme.size), strand: site.strand }, e.shiftKey)}
                    >
                      {formatBases(site.topCut + 1)}
                    </button>
                  ))}
                  {list.length > 6 ? `+${list.length - 6} more` : null}
                </td>
                <td className={`${td} opacity-60`} title={first.enzyme.suppliers.join(', ')}>
                  {first.enzyme.suppliers.length}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <Note>{`${rows.length} enzyme${rows.length === 1 ? '' : 's'} shown. Supplier counts come from REBASE.`}</Note>
    </Scroll>
  );
}

export function FeaturesTable({ doc, onSelect, onRemove, hidden, toggleHidden }: Common & { hidden:Set<string>; toggleHidden:(id:string|string[])=>void; onRemove: (id: string) => void }) {
  const [query,setQuery] = useState('');
  const [editing,setEditing]=useState<Feature|null>(null);
  const [translations,setTranslations] = useState(false);
  const visibilityKey = (id:string) => (translations?'translation/':'')+doc.id+'/'+id;
  const [filter,setFilter] = useState('');
  const available = translations ? doc.features.filter(f=>!f.translationDeleted && CODING_TYPES.has(f.type)) : doc.features;
  const types = [...new Set(available.map(f=>f.type))].sort();
  const hasPrimers=available.some(isPrimerAnnotation);
  const active = types.includes(filter)||(hasPrimers&&filter==='@primers') ? filter : '';
  const matches=available.filter(f=>(!active || (active==='@primers'?isPrimerAnnotation(f):f.type===active))
    && f.name.toLowerCase().includes(query.trim().toLowerCase()));
  const keys=matches.filter(f=>!translations||!hidden.has(doc.id+'/'+f.id)).map(f=>visibilityKey(f.id));
  const visible=keys.filter(key=>!hidden.has(key));
  if (doc.features.length === 0) return <Empty>No annotations yet. Select bases on the sequence, then Create annotation.</Empty>;
  return (
    <Scroll>
      {editing && <EditAnnotation doc={doc} feature={editing} onClose={()=>setEditing(null)}/>}
      <div className="flex flex-wrap items-center gap-2 p-2">
        <input type="search" aria-label="Find annotation" className="w-32 flex-1 rounded border border-current/20 px-2 py-1"
          value={query} placeholder="Find by name" onChange={e=>setQuery(e.target.value)}/>
        <button aria-pressed={translations} className="rounded border border-current/20 px-2 py-1 aria-pressed:bg-teal/20"
          onClick={()=>{setTranslations(!translations);setFilter('');}}>Translations</button>
      <select className="max-w-36 rounded border border-current/20 px-2 py-1" aria-label="Annotation type filter"
        value={active} onChange={e=>setFilter(e.target.value)}>
        <option value="">All annotations</option>
        {hasPrimers&&<option value="@primers">Primer annotations</option>}
        {types.map(t=><option key={t} value={t}>{t==='rep_origin'?'Origin (rep_origin)':t}</option>)}
      </select>
      {(active||query.trim())&&keys.length>0&&<div className="flex w-full items-center gap-3 text-xs">
        <span>{visible.length} of {keys.length} visible</span>
        <button className="ml-auto disabled:opacity-40" disabled={!visible.length} onClick={()=>toggleHidden(visible)}>Hide matches</button>
        <button className="disabled:opacity-40" disabled={visible.length===keys.length}
          onClick={()=>toggleHidden(keys.filter(key=>hidden.has(key)))}>Show matches</button>
      </div>}
      </div>
      <table className="w-full text-[12px]">
        <thead>
          <tr>
            <th className={th}>Name</th>
            <th className={th}>Type</th>
            <th className={th}>Range</th>
            <th className={th}>Visible</th>
            <th className={th} />
          </tr>
        </thead>
        <tbody>
          {matches.map((f) => (
            <tr
              key={f.id}
              onDoubleClick={()=>setEditing(f)}
              data-translation-row={translations ? f.id : undefined}
              className="cursor-pointer hover:bg-current/5"
              onClick={e => onSelect({ start: f.start, end: f.end, strand: f.strand }, e.shiftKey)}
            >
              <td className={td}>
                <span className="mr-2 inline-block h-2 w-2 rounded-full align-middle" style={{ background: featureColor(f) }} />
                {f.name}
              </td>
              <td className={`${td} opacity-70`}>{f.type}</td>
              <td className={td} title={formatBases(f.end-f.start+(f.end<f.start?doc.seq.length:0))+' bp'}>
                {formatBases(f.start+1)}–{formatBases(f.end>doc.seq.length?f.end-doc.seq.length:f.end)} {f.strand===1?'→':'←'}
              </td>
              <td className={td} aria-label="Visibility">
                <input aria-label={'Show '+f.name} type="checkbox" disabled={translations && hidden.has(doc.id+'/'+f.id)}
                  checked={!hidden.has(visibilityKey(f.id)) && !hidden.has(doc.id+'/'+f.id)}
                  onClick={e=>e.stopPropagation()} onChange={()=>toggleHidden(visibilityKey(f.id))}/>
              </td>
              <td className={td} aria-label="Actions">
                <button aria-label={'Edit '+f.name} className="mr-2 hover:underline" onClick={e=>{e.stopPropagation();setEditing(f);}}>Edit</button>
                {!translations && <button
                  className="opacity-50 hover:text-coral hover:opacity-100"
                  onClick={(e) => { e.stopPropagation(); onRemove(f.id); }}
                >
                  Delete
                </button>}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </Scroll>
  );
}

export function PrimersTable({doc,onSelect,actions,children}:Common & {actions:React.ReactNode;children:React.ReactNode}){
  const bindings=useMemo(()=>displaySites(doc),[doc]);
  const [tab,setTab]=useState('Primers');
  const [checked,setChecked]=useState<string[]>([]);
  const [confirm,setConfirm]=useState<string[]|null>(null);
  const selected=doc.primers.filter(p=>checked.includes(p.id));
  const pairs=new Map<string,typeof doc.primers>();
  for(const p of doc.primers){
    if(p.pairId)pairs.set(p.pairId,[...(pairs.get(p.pairId)??[]),p]);
  }
  const paired=[...pairs.values()].filter(list=>list.length===2);
  const rows=tab==='Pairs'?paired.flat():doc.primers;
  const all=rows.length>0 && rows.every(p=>checked.includes(p.id));
  const chosen=rows.filter(p=>checked.includes(p.id));
  function edit(ids:string[],mode:'detach'|'pair'|'unpair'){
    const group=mode==='pair'?newId('pair'):undefined;
    const old=new Set(selected.map(p=>p.pairId).filter(Boolean));
    useStore.getState().update(doc.id,d=>({...d,primers:d.primers.flatMap(p=>{
      const included=ids.includes(p.id);
      if(included && mode==='detach')return [];
      if(included && group)return [{...p,pairId:group}];
      if(p.pairId && (included || old.has(p.pairId))){
        const next={...p};
        delete next.pairId;
        return [next];
      }
      return [p];
    })}));
    setChecked([]);
    setConfirm(null);
  }
  return <div className="flex h-full flex-col">
    <div role="tablist" className="flex shrink-0 border-b border-current/10 pr-8">
      {['Primers','Pairs','Repository'].map(t=><button role="tab" key={t} aria-selected={t===tab}
        className="border-b-2 border-transparent px-4 py-3 uppercase tracking-wide aria-selected:border-teal aria-selected:text-teal"
        onClick={()=>{setTab(t);setChecked([]);}}>{t}</button>)}
    </div>
    {tab==='Repository'?<div className="min-h-0 flex-1 overflow-auto">{children}</div>:<>
      <div className="min-h-24 flex-1 overflow-auto px-3">
        <table className="w-full text-center tabular-nums" aria-label="Attached primers">
          <thead className="sticky top-0 z-10 bg-white dark:bg-navy-700">
            <tr className="border-b border-current/15 [&_th]:px-1 [&_th]:py-3 [&_th]:font-medium">
              <th><input type="checkbox" aria-label="Select all primers" disabled={!rows.length} checked={all}
                ref={el=>{if(el)el.indeterminate=!!chosen.length&&!all;}} onChange={()=>setChecked(all?[]:rows.map(p=>p.id))}/></th>
              <th>Name</th><th>Nucleotide Type</th><th>Position</th><th>T<sub>m</sub></th>
            </tr>
          </thead>
          <tbody>{rows.map((p,index)=>{
            const hits=bindings.filter(b=>b.primerId===p.id);
            const first=hits[0];
            return <tr key={p.id} data-attached-primer={p.id} aria-selected={checked.includes(p.id)}
              className={'hover:bg-current/5 aria-selected:bg-teal/10 [&_td]:px-1 [&_td]:py-2.5 '+(tab==='Pairs' && index%2?'border-b border-current/15':'')}>
              <td aria-label="Select"><input type="checkbox" aria-label={'Select primer '+p.name} checked={checked.includes(p.id)}
                onChange={e=>setChecked(e.target.checked?[...checked,p.id]:checked.filter(id=>id!==p.id))}/></td>
              <td aria-label={p.name} title={p.sequence+' · '+p.sequence.length+' nt · '+(gcContent(p.sequence)*100).toFixed(1)+'% GC'}>
                <button id={'primer-row-'+p.id} className="max-w-32 truncate hover:underline focus:bg-teal/20"
                  onClick={e=>first&&onSelect({start:first.start,end:first.end,strand:first.strand},e.shiftKey)}>{p.name}</button>
                <div className="max-w-40 text-[10px] opacity-65"><PrimerLocation primer={p}/></div>
              </td>
              <td>DNA</td>
              <td>{!hits.length?'No site':hits.map((b,i)=><button key={i} title={describeBinding(b)}
                className="mx-1 whitespace-nowrap hover:underline" onClick={e=>onSelect({start:b.start,end:b.end,strand:b.strand},e.shiftKey)}>
                {b.strand===1?'+/ '+b.end:'−/ '+(b.start+1)}
                {b.mismatches>0&&<span className="ml-1 text-amber">{b.mismatches}✕</span>}
              </button>)}</td>
              <td className="whitespace-nowrap">{meltingTemp(p.sequence).toFixed(1)}°C</td>
            </tr>;
          })}</tbody>
        </table>
        {!rows.length&&<Empty>{tab==='Pairs'?'Select two primers under Primers, then choose Pair selected in Bulk Actions.':'No primers yet.'}</Empty>}
      </div>
      <div className="relative mx-4 border-b border-current/15 py-3">
        <select aria-label="Bulk Actions" value="" disabled={!chosen.length} className="bg-transparent disabled:opacity-40"
          onChange={e=>{
            const ids=chosen.map(p=>p.id);
            if(e.target.value==='detach')setConfirm(ids);
            else edit(ids,e.target.value==='pair'?'pair':'unpair');
          }}>
          <option disabled value="">Bulk Actions{chosen.length?' ('+chosen.length+')':''}</option>
          <option value="pair" disabled={chosen.length!==2 || chosen.some(p=>p.pairId && (pairs.get(p.pairId)?.length??0)>1)}>Pair selected</option>
          <option value="unpair" disabled={!chosen.some(p=>p.pairId)}>Unpair selected</option>
          <option value="detach">Detach selected</option>
        </select>
      </div>
    </>}
    <div className="mx-4 grid grid-cols-2 gap-4 border-b border-current/15 py-3">{actions}</div>
    <button className="m-4 mt-3 rounded bg-red-600 py-2 text-white disabled:opacity-40" disabled={!doc.primers.length}
      onClick={()=>setConfirm(doc.primers.map(p=>p.id))}>Detach all primers</button>
    {confirm&&<Modal title="Detach primers" onClose={()=>setConfirm(null)} footer={<>
      <button onClick={()=>setConfirm(null)}>Cancel</button>
      <button className="rounded bg-red-600 px-3 py-2 text-white" onClick={()=>edit(confirm,'detach')}>Detach</button>
    </>}>Detach {confirm.length} from {doc.name}? Repository entries will be kept.</Modal>}
  </div>;
}

export function HistoryList({ doc }: { doc: DnaSequence }) {
  if (doc.history.length === 0) {
    return <Empty>Nothing recorded yet. Cloning steps appear here with the construct they produced.</Empty>;
  }
  return (
    <Scroll>
      <ol className="p-4">
        {doc.history.map((step, i) => (
          <li key={step.id} className="relative mb-4 border-l border-current/20 pl-5">
            <span className="absolute top-1 -left-[5px] h-2.5 w-2.5 rounded-full bg-teal" />
            <div className="text-[11px] uppercase tracking-wide opacity-50">{step.kind.replace(/-/g, ' ')}</div>
            <div className="mt-0.5">{step.description}</div>
            <div className="mt-0.5 text-[11px] opacity-45">
              {new Date(step.at).toLocaleString()} {i === doc.history.length - 1 ? '· most recent' : ''}
            </div>
          </li>
        ))}
      </ol>
    </Scroll>
  );
}

/**
 * The bar along the bottom: the length of the whole
 * sequence, then the start, end, length, GC and melting temperature of what is
 * selected. With nothing selected it shows where the cursor sits.
 */
export function SelectionBar({ doc, selection, cursor, onReveal }: {
  onReveal: () => void;
  doc: DnaSequence;
  selection: Selection | null;
  cursor?: number | null;
}) {
  const fields: Array<[string, string]> = [['Bases', formatBases(doc.seq.length)]];

  if (selection) {
    const length = selection.end - selection.start;
    const region = subsequence(doc, selection.start, selection.end);
    fields.push(
      ['Start', formatBases(selection.start + 1)],
      ['End', formatBases(selection.end)],
      ['Length', formatBases(length)],
      ['GC', `${(gcContent(region) * 100).toFixed(2)}%`],
      ['Melting temp', `${meltingTemp(region).toFixed(1)} \u00B0C`],
    );
  } else {
    fields.push(
      ['Position', cursor === null || cursor === undefined ? '\u2014' : formatBases(Math.min(cursor, doc.seq.length) + 1)],
      ['Topology', doc.topology],
      ['GC', `${(gcContent(doc.seq) * 100).toFixed(2)}%`],
    );
  }

  return (
    <span className="flex flex-wrap items-center gap-x-5 gap-y-0.5">
      {fields.map(([label, value]) => (
        selection && (label === 'Start' || label === 'End') ? (
          <button key={label} className="cursor-pointer hover:underline" title="Show selection in sequence" onClick={onReveal}>
            <span className="mr-1.5 text-[10px] font-medium uppercase tracking-[0.07em] opacity-50">{label}</span>
            <span className="tabular-nums">{value}</span>
          </button>
        ) : <span key={label}>
          <span className="mr-1.5 text-[10px] font-medium uppercase tracking-[0.07em] opacity-50">{label}</span>
          <span className="tabular-nums">{value}</span>
        </span>
      ))}
    </span>
  );
}

function Scroll({ children }: { children: React.ReactNode }) {
  return <div className="h-full overflow-auto">{children}</div>;
}

function Empty({ children }: { children: React.ReactNode }) {
  return <div className="p-6 text-sm opacity-60">{children}</div>;
}

function Note({ children }: { children: React.ReactNode }) {
  return <p className="px-3 py-2 text-[11px] opacity-45">{children}</p>;
}

/** A sentence describing how a primer sits on the template. */
export function describeBinding(b: DisplaySite): string {
  if ('marks' in b) return `Selected site ${b.start+1}–${b.end} · ${b.strand===1?'forward':'reverse'} · ${b.mismatches} mismatch${b.mismatches===1?'':'es'}`;
  const where = `${b.matchLength} bases match from ${formatBases(b.start + 1)} on the ${b.strand === 1 ? 'forward' : 'reverse'} strand`;
  const parts = [where];
  if (b.mismatches > 0) parts.push(`${b.mismatches} of the ${b.tail.length} bases in the 5′ tail (${b.tail}) do not match`);
  else if (b.tail.length > 0) parts.push(`its 5′ tail (${b.tail}) matches too`);
  if (b.overhang > 0) parts.push(`${b.overhang} bases hang off the end`);
  return `${parts.join('; ')}.`;
}
