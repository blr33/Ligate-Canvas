import {copied} from './CopyNotice';
import {useStore} from '../state/store';
import {RepositoryDestination} from './RepositoryContext';
import {FileDrop} from './FileDrop';
import {importFile,OPENABLE_EXTENSIONS} from '../core/formats';
import {readRecord} from './projectFiles';
import {selectedSite} from './primerSites';
import { DraftPreview } from './PrimerReview';
import { useEffect, useMemo, useState } from 'react';
import { BUILTIN_PARTS, type AnnotationHit, detectParts, libraryFromDocuments } from '../core/annotate';
import { COMMON_ENZYMES, ENZYMES, type Enzyme, enzymeByName, findCutSites } from '../core/enzymes';
import { LADDER_100BP, LADDER_1KB, simulateGel } from '../core/gel';
import { restrictionClone } from '../core/cloning';
import { assemblyPrimers, planGibson, planGoldenGate, TYPE_IIS } from '../core/assembly';
import { optimizeCoding, parseCodonTable, usageFromSequences } from '../core/codon';
import { findGuides, findOffTargets, NUCLEASES, type Nuclease } from '../core/crispr';
import { findOrfs, type Orf } from '../core/orf';
import { designPrimerPair, type PrimerCandidate } from '../core/primers';
import { alignReadsToTemplate, type MultipleAlignment, progressiveMsa } from '../core/msa';
import {
  type AlignColumn, alignRead, coverageOf, describeAlignment, parseRead,
  type ReadAlignment, type SangerRead,
} from '../core/sanger';
import { newId, normalizeSeq, reverseComplement, subsequence } from '../core/sequence';
import type { DnaSequence, Feature, Strand } from '../core/types';
import type { Selection } from '../state/store';
import { formatBases } from './geometry';
import Modal, { buttonClass, inputClass, primaryButtonClass } from './Modal';

/** Annotation types that code for protein, and so can be translated. */
export const CODING_ANNOTATION_TYPES = new Set(['CDS', 'gene', 'mat_peptide', 'sig_peptide']);

export function AddFeatureDialog({ selection, onAdd, onClose, initialType='misc_feature' }: {
  initialType?: string;
  selection: Selection;
  onAdd: (name: string, type: string, strand: Strand, alsoTranslate: boolean) => void;
  onClose: () => void;
}) {
  const [name, setName] = useState('');
  const [type, setType] = useState(initialType);
  const [strand, setStrand] = useState<Strand>(selection.strand);
  const [alsoTranslate, setAlsoTranslate] = useState(false);
  const coding = CODING_ANNOTATION_TYPES.has(type);
  const length = selection.end - selection.start;

  return (
    <Modal
      title="Create annotation"
      onClose={onClose}
      footer={
        <>
          <button className={buttonClass} onClick={onClose}>Cancel</button>
          <button
            className={primaryButtonClass}
            disabled={name.trim() === ''}
            onClick={() => { onAdd(name.trim(), type, strand, coding && alsoTranslate); onClose(); }}
          >
            Save annotation
          </button>
        </>
      }
    >
      <p className="mb-3 opacity-65">
        {`Bases ${selection.start + 1}–${selection.end} (${selection.end - selection.start} bp).`}
      </p>
      <label className="mb-3 block">
        <span className="mb-1 block opacity-65">Name</span>
        <input className={inputClass} value={name} autoFocus onChange={(e) => setName(e.target.value)} />
      </label>
      <label className="mb-3 block">
        <span className="mb-1 block opacity-65">Type</span>
        <select className={inputClass} value={type} onChange={(e) => setType(e.target.value)}>
          {['CDS', 'gene', 'promoter', 'terminator', 'rep_origin', 'RBS', 'primer_bind', 'protein_bind', 'misc_feature']
            .map((t) => <option key={t} value={t}>{t}</option>)}
        </select>
      </label>
      <label className="block">
        <span className="mb-1 block opacity-65">Strand</span>
        <select className={inputClass} value={strand} onChange={(e) => setStrand(Number(e.target.value) as Strand)}>
          <option value={1}>forward</option>
          <option value={-1}>reverse</option>
        </select>
      </label>
      {coding && (
        <label className="mt-3 flex items-start gap-2">
          <input
            type="checkbox"
            className="mt-0.5"
            checked={alsoTranslate}
            onChange={(e) => setAlsoTranslate(e.target.checked)}
          />
          <span>
            <span className="block">Also open the translation as a protein file</span>
            <span className="block opacity-55">
              {`${Math.floor(length / 3)} residues, kept beside this sequence and linked back to it.`}
            </span>
          </span>
        </label>
      )}
    </Modal>
  );
}

export function AddPrimerDialog({ doc, selection, strand: initial = 1, onAdd, onClose }: {
  doc: DnaSequence;
  selection: Selection;
  /** A reverse primer is the reverse complement of the selected bases. */
  strand?: Strand;
  onAdd: (name: string, sequence: string, keep: boolean, overhang: number, site?: {edge:number;strand:Strand}) => void;
  onClose: () => void;
}) {
  const bases = subsequence(doc, selection.start, selection.end);
  const [strand,setStrand] = useState(initial);
  const [keep,setKeep] = useState(false);
  const region = strand === 1 ? bases : reverseComplement(bases);
  const [name, setName] = useState('');
  const [sequence, setSequence] = useState(region);
  const clean = normalizeSeq(sequence);
  const [tail,setTail]=useState<number|null>(null);
  const autoTail=Math.max(0,clean.length-region.length);
  const overhang=Math.min(clean.length,tail??autoTail);
  const site={strand,edge:strand===1?selection.end:selection.start};
  // Select All followed by a shorter paste is also used to search an entire file.
  const search=region.length===doc.seq.length && clean.length<region.length && tail===null;
  const preview=selectedSite(doc,{id:'draft',name,sequence:clean,overhang},site);
  const duplicate = doc.primers.some(p=>p.sequence===clean);
  const error=!clean?'Enter a sequence.':
    /[^ACGTRYSWKMBDHVN\s]/i.test(sequence)?'Use DNA letters only.':
    overhang===clean.length?'The overhang covers the entire primer.':
    overhang<autoTail?'The highlighted portion exceeds the selection. Increase the overhang or select more bases.':
    duplicate?'Already attached to this sequence.':
    !search && preview.mismatches===clean.length-overhang?'No bases match the selected site. Check the strand or selection.':
    !name.trim()?'Enter a primer name.':'';
  function save() {
    if (error) return;
    onAdd(name.trim(),clean,keep,overhang,search?undefined:site);
    onClose();
  }

  return (
    <Modal
      title={strand === 1 ? 'Create forward primer' : 'Create reverse primer'}
      onClose={onClose}
      footer={
        <>
          <button className={buttonClass} onClick={onClose}>Cancel</button>
          <button
            className={primaryButtonClass}
            disabled={!!error} aria-describedby="primer-reason"
            onClick={save}
          >
            Add
          </button>
        </>
      }
    >
      <label className="mb-3 block">
        <span className="mb-1 block opacity-65">Name</span>
        <input className={inputClass} value={name} autoFocus onKeyDown={e=>{if(e.key==="Enter") save();}} onChange={(e) => setName(e.target.value)} />
      </label>
      <label className="block">
        <span className="mb-1 block opacity-65">Sequence</span>
        <textarea
          className={`${inputClass} seq-mono h-14`}
          value={sequence}
          onChange={(e) => setSequence(e.target.value.toUpperCase())}
        />
      </label>
      <div className="mt-2 flex items-center gap-2">
        <select className={buttonClass} aria-label="Strand" value={strand} onChange={()=>{
          setStrand(strand===1 ? -1 : 1);
          setSequence(clean.slice(0,overhang)+reverseComplement(clean.slice(overhang)));
        }}><option value="1">Forward</option><option value="-1">Reverse</option></select>
        <button className={buttonClass} onClick={()=>{setSequence(region);setTail(null);}}>Reset to selection</button>
        <label><input type="checkbox" checked={keep} onChange={e=>setKeep(e.target.checked)}/> Save to repository</label>
      </div>
      <RepositoryDestination enabled={keep}/>

      <div className="mt-3 flex items-center gap-3 text-xs">
        <label className="shrink-0">Overhang <input type="number" min={0} max={clean.length} className="w-14 rounded border border-current/15 px-1 py-1"
          value={overhang} onChange={e=>setTail(Math.max(0,Math.min(clean.length,Math.floor(Number(e.target.value)))))}/></label>
        <div className="seq-mono break-all text-sm">5′ {search?clean.toLowerCase():preview.marks.map((mark,i)=>
          <span key={i} data-preview={mark} className={mark==='paired'?'bg-sky-300 text-black':mark==='tail'?'opacity-45':'text-red-700 dark:text-red-400'}>{clean[i]?.toLowerCase()}</span>)} 3′</div>
      </div>
      {search ? <><p className="mt-2 text-xs">Searching the entire sequence. Select a specific region to pin the annotation.</p><DraftPreview doc={doc} sequence={clean}/></> :
        clean && overhang>=autoTail && overhang<clean.length && <details className="mt-3 text-xs">
          <summary className="cursor-pointer">{strand===1?'Forward':'Reverse'} · {preview.start+1}–{preview.end} · 3′ at {strand===1?preview.end:preview.start+1}</summary>
          <p className="mt-1 opacity-70">Blue letters match the selected site. Gray letters are the overhang. Add saves an annotation here.</p>
        </details>}
      {!search && overhang>=autoTail && preview.mismatches>0 && preview.mismatches<clean.length-overhang &&
        <p role="status" className="mt-2 text-xs text-red-700 dark:text-red-400">{preview.mismatches} {preview.mismatches===1?'base differs':'bases differ'} from the selected site. You can still attach this primer.</p>}
      <p id="primer-reason" role="status" className="mt-2 text-xs opacity-80">{error}</p>
    </Modal>
  );
}

export function DesignPrimersDialog({ doc, selection, onAdd, onClose }: {
  doc: DnaSequence;
  selection: Selection | null;
  onAdd: (primers: Array<{ name: string; sequence: string }>) => void;
  onClose: () => void;
}) {
  // With nothing selected, offer to amplify the whole sequence.
  const region = selection ?? { start: 0, end: doc.seq.length, strand: 1 as Strand };
  const [targetTm, setTargetTm] = useState(60);
  const [minLength, setMinLength] = useState(18);
  const [maxLength, setMaxLength] = useState(30);
  const [prefix, setPrefix] = useState(doc.name.replace(/\s+/g, '_'));

  const pair = useMemo(
    () => designPrimerPair(doc, region.start, region.end, { targetTm, minLength, maxLength }),
    [doc, region.start, region.end, targetTm, minLength, maxLength],
  );

  const rows: Array<[string, PrimerCandidate]> = pair ? [['Forward', pair.forward], ['Reverse', pair.reverse]] : [];

  return (
    <Modal
      title="Design primers"
      onClose={onClose}
      footer={
        <>
          <button className={buttonClass} onClick={onClose}>Cancel</button>
          <button
            className={primaryButtonClass}
            disabled={!pair}
            onClick={() => {
              if (!pair) return;
              onAdd([
                { name: `${prefix}_F`, sequence: pair.forward.sequence },
                { name: `${prefix}_R`, sequence: pair.reverse.sequence },
              ]);
              onClose();
            }}
          >
            Add both primers
          </button>
        </>
      }
    >
      <RepositoryDestination enabled={false}/>
      <p className="mb-3 opacity-65">
        {selection
          ? `A pair that amplifies bases ${formatBases(region.start + 1)}–${formatBases(region.end)} (${formatBases(region.end - region.start)} bp).`
          : `Nothing is selected, so this amplifies the whole of ${doc.name} (${formatBases(doc.seq.length)} bp). Select a region first to amplify part of it.`}
      </p>

      <div className="mb-3 grid grid-cols-3 gap-3">
        <label className="block">
          <span className="mb-1 block opacity-65">Melting temperature</span>
          <input
            className={inputClass}
            type="number"
            min={45}
            max={75}
            value={targetTm}
            onChange={(e) => setTargetTm(clamp(Number(e.target.value), 45, 75))}
          />
        </label>
        <label className="block">
          <span className="mb-1 block opacity-65">Shortest</span>
          <input
            className={inputClass}
            type="number"
            min={15}
            max={maxLength}
            value={minLength}
            onChange={(e) => setMinLength(clamp(Number(e.target.value), 15, maxLength))}
          />
        </label>
        <label className="block">
          <span className="mb-1 block opacity-65">Longest</span>
          <input
            className={inputClass}
            type="number"
            min={minLength}
            max={45}
            value={maxLength}
            onChange={(e) => setMaxLength(clamp(Number(e.target.value), minLength, 45))}
          />
        </label>
      </div>

      {pair ? (
        <>
          <table className="mb-3 w-full text-left">
            <thead>
              <tr className="opacity-65">
                <th className="py-1 pr-2 font-normal">Primer</th>
                <th className="py-1 pr-2 font-normal">Sequence (5′ to 3′)</th>
                <th className="py-1 pr-2 font-normal">Length</th>
                <th className="py-1 pr-2 font-normal">GC</th>
                <th className="py-1 font-normal">Tm</th>
              </tr>
            </thead>
            <tbody>
              {rows.map(([label, c]) => (
                <tr key={label} className="border-t border-current/10">
                  <td className="py-1 pr-2">{label}</td>
                  <td className="seq-mono py-1 pr-2 break-all">{c.sequence}</td>
                  <td className="py-1 pr-2">{c.length} nt</td>
                  <td className="py-1 pr-2">{(c.gc * 100).toFixed(0)}%</td>
                  <td className="py-1">{c.tm.toFixed(1)} °C</td>
                </tr>
              ))}
            </tbody>
          </table>

          <label className="mb-3 block">
            <span className="mb-1 block opacity-65">Name them</span>
            <input className={inputClass} value={prefix} onChange={(e) => setPrefix(e.target.value)} />
            <span className="mt-1 block text-[11px] opacity-55">{`Saved as ${prefix}_F and ${prefix}_R.`}</span>
          </label>

          {pair.warnings.length > 0 && (
            <ul className="list-disc pl-5 text-[11px] text-amber">
              {pair.warnings.map((w) => <li key={w}>{w}</li>)}
            </ul>
          )}
        </>
      ) : (
        <p className="text-coral">
          This region is too short, or has too many ambiguous bases, to design a pair for. Select at least
          {` ${minLength * 2} `}
          clear bases.
        </p>
      )}
    </Modal>
  );
}

const clamp = (value: number, low: number, high: number) =>
  Number.isFinite(value) ? Math.min(high, Math.max(low, Math.round(value))) : low;

export function DetectFeaturesDialog({ doc, documents, onAdd, onClose }: {
  doc: DnaSequence;
  documents: DnaSequence[];
  onAdd: (features: Array<Omit<Feature, 'id'>>) => void;
  onClose: () => void;
}) {
  const [useOpenFiles, setUseOpenFiles] = useState(true);

  const hits = useMemo(() => {
    const library = useOpenFiles
      ? [...BUILTIN_PARTS, ...libraryFromDocuments(documents, doc.id)]
      : BUILTIN_PARTS;
    return detectParts(doc, library);
  }, [doc, documents, useOpenFiles]);

  const fresh = useMemo(() => hits.filter((h) => !h.alreadyPresent), [hits]);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const keyOf = (h: AnnotationHit) => `${h.name}:${h.start}:${h.end}:${h.strand}`;

  // Everything newly found starts ticked, so the common case is one click.
  useEffect(() => setPicked(new Set(fresh.map(keyOf))), [fresh]);

  const toggle = (key: string) =>
    setPicked((p) => {
      const next = new Set(p);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });

  const otherFiles = documents.filter((d) => d.id !== doc.id).length;

  return (
    <Modal
      title="Detect common features"
      onClose={onClose}
      footer={
        <>
          <button className={buttonClass} onClick={onClose}>Cancel</button>
          <button
            className={primaryButtonClass}
            disabled={picked.size === 0}
            onClick={() => {
              onAdd(
                fresh
                  .filter((h) => picked.has(keyOf(h)))
                  .map((h) => ({ name: h.name, type: h.type, start: h.start, end: h.end, strand: h.strand })),
              );
              onClose();
            }}
          >
            {`Add ${picked.size} feature${picked.size === 1 ? '' : 's'}`}
          </button>
        </>
      }
    >
      <p className="mb-3 opacity-65">
        Ligate knows standard promoters, recombinase sites and peptide tags. Peptide tags are matched
        by the amino acids they encode, so any choice of codons is found.
      </p>

      <label className="mb-3 flex items-center gap-2">
        <input type="checkbox" checked={useOpenFiles} onChange={() => setUseOpenFiles((v) => !v)} />
        <span>
          {otherFiles > 0
            ? `Also match against the features of the other ${otherFiles} open sequence${otherFiles === 1 ? '' : 's'}`
            : 'Also match against other open sequences (none are open)'}
        </span>
      </label>

      {hits.length === 0 ? (
        <p className="opacity-65">Nothing recognised in {doc.name}.</p>
      ) : (
        <div className="max-h-72 overflow-auto">
          <table className="w-full text-left">
            <thead>
              <tr className="opacity-65">
                <th className="py-1 pr-2 font-normal" />
                <th className="py-1 pr-2 font-normal">Feature</th>
                <th className="py-1 pr-2 font-normal">Position</th>
                <th className="py-1 font-normal">Recognised as</th>
              </tr>
            </thead>
            <tbody>
              {hits.map((h) => {
                const key = keyOf(h);
                return (
                  <tr key={key} className="border-t border-current/10">
                    <td className="py-1 pr-2">
                      <input
                        type="checkbox"
                        checked={picked.has(key)}
                        disabled={h.alreadyPresent}
                        onChange={() => toggle(key)}
                      />
                    </td>
                    <td className="py-1 pr-2">
                      {h.name}
                      <span className="ml-1 opacity-50">{h.type}</span>
                    </td>
                    <td className="py-1 pr-2 whitespace-nowrap">
                      {`${formatBases(h.start + 1)}–${formatBases(h.end)} ${h.strand === 1 ? '→' : '←'}`}
                    </td>
                    <td className="py-1 opacity-60">
                      {h.alreadyPresent ? 'already annotated' : h.source}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </Modal>
  );
}

export function OrfDialog({ doc, onAdd, onSelect, onClose }: {
  doc: DnaSequence;
  onAdd: (features: Array<Omit<Feature, 'id'>>) => void;
  onSelect: (selection: Selection) => void;
  onClose: () => void;
}) {
  const [minAminoAcids, setMinAminoAcids] = useState(50);
  const [requireStart, setRequireStart] = useState(true);
  const orfs = useMemo(
    () => findOrfs(doc, { minAminoAcids, requireStart }),
    [doc, minAminoAcids, requireStart],
  );
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const keyOf = (o: Orf) => `${o.start}:${o.end}:${o.strand}`;

  const toggle = (key: string) =>
    setPicked((p) => {
      const next = new Set(p);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });

  return (
    <Modal
      title="Open reading frames"
      onClose={onClose}
      footer={
        <>
          <button className={buttonClass} onClick={onClose}>Close</button>
          <button
            className={primaryButtonClass}
            disabled={picked.size === 0}
            onClick={() => {
              onAdd(
                orfs
                  .filter((o) => picked.has(keyOf(o)))
                  .map((o, i) => ({
                    name: `ORF ${i + 1}`,
                    type: 'CDS',
                    start: o.start,
                    end: o.end,
                    strand: o.strand,
                  })),
              );
              onClose();
            }}
          >
            {`Add ${picked.size} as feature${picked.size === 1 ? '' : 's'}`}
          </button>
        </>
      }
    >
      <div className="mb-3 flex items-end gap-4">
        <label className="block">
          <span className="mb-1 block opacity-65">Shortest, in amino acids</span>
          <input
            className={inputClass}
            type="number"
            min={10}
            max={1000}
            value={minAminoAcids}
            onChange={(e) => setMinAminoAcids(Math.max(10, Math.round(Number(e.target.value)) || 10))}
          />
        </label>
        <label className="mb-2 flex items-center gap-2">
          <input type="checkbox" checked={requireStart} onChange={() => setRequireStart((v) => !v)} />
          <span>Must begin with ATG</span>
        </label>
      </div>

      {orfs.length === 0 ? (
        <p className="opacity-65">
          {`No reading frame of ${minAminoAcids} amino acids or more${requireStart ? ' beginning with ATG' : ''}.`}
        </p>
      ) : (
        <div className="max-h-72 overflow-auto">
          <table className="w-full text-left">
            <thead>
              <tr className="opacity-65">
                <th className="py-1 pr-2 font-normal" />
                <th className="py-1 pr-2 font-normal">Position</th>
                <th className="py-1 pr-2 font-normal">Strand</th>
                <th className="py-1 pr-2 font-normal">Length</th>
                <th className="py-1 font-normal">Protein</th>
              </tr>
            </thead>
            <tbody>
              {orfs.map((o) => {
                const key = keyOf(o);
                return (
                  <tr key={key} className="border-t border-current/10">
                    <td className="py-1 pr-2">
                      <input type="checkbox" checked={picked.has(key)} onChange={() => toggle(key)} />
                    </td>
                    <td className="py-1 pr-2 whitespace-nowrap">
                      <button
                        className="underline decoration-dotted underline-offset-2 hover:text-teal"
                        onClick={() => onSelect({ start: o.start, end: o.end, strand: o.strand })}
                      >
                        {`${formatBases(o.start + 1)}–${formatBases(o.end)}`}
                      </button>
                    </td>
                    <td className="py-1 pr-2">{o.strand === 1 ? 'forward' : 'reverse'}</td>
                    <td className="py-1 pr-2 whitespace-nowrap">{`${formatBases(o.protein.replace('*', '').length)} aa`}</td>
                    <td className="seq-mono py-1 text-[11px] opacity-70">
                      {o.protein.length > 24 ? `${o.protein.slice(0, 24)}…` : o.protein}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </Modal>
  );
}

export function GelDialog({ doc, enzymeSet, onClose }: {
  doc: DnaSequence;
  enzymeSet: Enzyme[];
  onClose: () => void;
}) {
  const [percent, setPercent] = useState(1);
  const [ladder, setLadder] = useState<'1kb' | '100bp'>('1kb');

  // A gel has room for a handful of lanes. An enzyme that cuts two to six times
  // gives a pattern worth looking at; one that cuts once only linearises the
  // plasmid, and one that cuts many times gives a smear, so those come last.
  const MAX_LANES = 6;
  const { cutters, extra } = useMemo(() => {
    const rank = (cuts: number) => (cuts >= 2 && cuts <= 6 ? 0 : cuts === 1 ? 1 : 2);
    const cutting = enzymeSet
      .map((enzyme) => ({ enzyme, cuts: findCutSites(doc, [enzyme]).length }))
      .filter((e) => e.cuts > 0)
      .sort((a, b) => rank(a.cuts) - rank(b.cuts) || a.cuts - b.cuts || a.enzyme.name.localeCompare(b.enzyme.name));
    return {
      cutters: cutting.slice(0, MAX_LANES).map((e) => e.enzyme),
      extra: Math.max(0, cutting.length - MAX_LANES),
    };
  }, [doc, enzymeSet]);

  const lanes = useMemo(() => {
    const digests = cutters.map((e) => [e]);
    if (cutters.length > 1) digests.push(cutters);
    return simulateGel(doc, digests, { percent, ladder: ladder === '1kb' ? LADDER_1KB : LADDER_100BP });
  }, [doc, cutters, percent, ladder]);

  const laneWidth = 80;
  const bandWidth = 48;
  const leftMargin = 44;
  const gelHeight = 330;
  const width = Math.max(260, leftMargin + lanes.length * laneWidth + 10);

  return (
    <Modal
      title="Agarose gel"
      wide
      onClose={onClose}
      footer={<button className={primaryButtonClass} onClick={onClose}>Close gel</button>}
    >
      <div className="mb-3 flex items-end gap-4">
        <label className="block">
          <span className="mb-1 block opacity-65">Agarose</span>
          <select className={inputClass} value={percent} onChange={(e) => setPercent(Number(e.target.value))}>
            {[0.7, 0.8, 1, 1.5, 2].map((p) => <option key={p} value={p}>{`${p}%`}</option>)}
          </select>
        </label>
        <label className="block">
          <span className="mb-1 block opacity-65">Ladder</span>
          <select className={inputClass} value={ladder} onChange={(e) => setLadder(e.target.value as '1kb' | '100bp')}>
            <option value="1kb">1 kb</option>
            <option value="100bp">100 bp</option>
          </select>
        </label>
      </div>

      {cutters.length === 0 ? (
        <p className="mb-3 text-amber">
          None of the chosen enzymes cut {doc.name}. Choose others under Enzymes › Choose Enzymes.
        </p>
      ) : (
        <p className="mb-2 opacity-65">
          {`A lane for each of ${cutters.length} enzyme${cutters.length === 1 ? '' : 's'} that cut ${doc.name}, and one with all of them together.`}
          {extra > 0 ? ` ${extra} more cut it; narrow the set under Enzymes › Choose Enzymes to see those instead.` : ''}
        </p>
      )}

      <div className="overflow-x-auto">
        <svg
          width={width}
          height={gelHeight + 34}
          role="img"
          aria-label={`Simulated agarose gel of ${doc.name}`}
          className="rounded bg-[#10151f]"
        >
          {lanes.map((lane, i) => {
            const x = leftMargin + i * laneWidth;
            // Bands that nearly touch would have labels on top of one another.
            let lastLabel = -99;
            return (
              <g key={lane.name}>
                <text x={x + bandWidth / 2} y={14} textAnchor="middle" fontSize="9" fill="#93a0ba">
                  {lane.name.length > 11 ? `${lane.name.slice(0, 10)}…` : lane.name}
                </text>
                {/* The well each lane was loaded into. */}
                <rect x={x} y={20} width={bandWidth} height={5} fill="#1d2640" />
                {lane.bands.map((band) => {
                  const y = 20 + band.distance * gelHeight;
                  const labelled = y - lastLabel >= 9;
                  if (labelled) lastLabel = y;
                  return (
                    <g key={band.length}>
                      <rect
                        x={x}
                        y={y}
                        width={bandWidth}
                        height={Math.min(7, 3 + Math.log10(band.length * band.count) * 0.9)}
                        rx={1.5}
                        fill={i === 0 ? '#5d6e92' : '#22c3a6'}
                        opacity={0.55 + Math.min(0.45, band.count * 0.2)}
                      />
                      <title>{`${formatBases(band.length)} bp${band.count > 1 ? ` × ${band.count}` : ''}`}</title>
                      {labelled && (
                        <text
                          x={i === 0 ? x - 4 : x + laneWidth - 6}
                          y={y + 6}
                          fontSize="8"
                          textAnchor="end"
                          fill="#7f8ca8"
                        >
                          {formatBases(band.length)}
                          {band.count > 1 ? ` ×${band.count}` : ''}
                        </text>
                      )}
                    </g>
                  );
                })}
                {lane.uncut && (
                  <text x={x + bandWidth / 2} y={gelHeight + 30} textAnchor="middle" fontSize="8" fill="#b08968">
                    uncut
                  </text>
                )}
              </g>
            );
          })}
        </svg>
      </div>

      <p className="mt-2 text-[11px] opacity-55">
        Band positions follow the logarithm of fragment length, which is how a gel separates DNA.
        They show where bands sit relative to one another, not the millimetres of a particular run.
        A lane marked “uncut” holds circular DNA, which runs at a position supercoiling decides.
      </p>
    </Modal>
  );
}

export function EnzymeSetDialog({ current, onChoose, onClose }: {
  current: Enzyme[];
  onChoose: (enzymes: Enzyme[]) => void;
  onClose: () => void;
}) {
  const [query, setQuery] = useState('');
  const chosen = useMemo(() => new Set(current.map((e) => e.name)), [current]);
  const [picked, setPicked] = useState<Set<string>>(chosen);

  const matches = useMemo(() => {
    const q = query.trim().toLowerCase();
    const pool = q ? ENZYMES.filter((e) => e.name.toLowerCase().includes(q) || e.site.includes(q.toUpperCase())) : ENZYMES;
    return pool.slice(0, 300);
  }, [query]);

  const toggle = (name: string) =>
    setPicked((p) => {
      const next = new Set(p);
      if (next.has(name)) next.delete(name);
      else next.add(name);
      return next;
    });

  return (
    <Modal
      title="Choose enzyme set"
      onClose={onClose}
      footer={
        <>
          <button className={buttonClass} onClick={() => setPicked(new Set(COMMON_ENZYMES.map((e) => e.name)))}>
            Common cutters
          </button>
          <button className={buttonClass} onClick={onClose}>Cancel</button>
          <button
            className={primaryButtonClass}
            onClick={() => {
              onChoose(ENZYMES.filter((e) => picked.has(e.name)));
              onClose();
            }}
          >
            {`Use ${picked.size} enzyme${picked.size === 1 ? '' : 's'}`}
          </button>
        </>
      }
    >
      <input
        className={`${inputClass} mb-3`}
        placeholder="Search by name or recognition site"
        value={query}
        autoFocus
        onChange={(e) => setQuery(e.target.value)}
      />
      <ul className="grid grid-cols-2 gap-x-4">
        {matches.map((e) => (
          <li key={e.name}>
            <label className="flex cursor-pointer items-center gap-2 py-0.5">
              <input type="checkbox" checked={picked.has(e.name)} onChange={() => toggle(e.name)} />
              <span className="font-medium">{e.name}</span>
              <span className="seq-mono opacity-55">{e.site}</span>
            </label>
          </li>
        ))}
      </ul>
      {matches.length === 300 && <p className="mt-2 opacity-45">Showing the first 300 matches.</p>}
    </Modal>
  );
}

export function RestrictionCloneDialog({ documents, activeId, onDone, onClose }: {
  documents: DnaSequence[];
  activeId: string;
  onDone: (result: DnaSequence, note: string) => void;
  onClose: () => void;
}) {
  const [vectorId, setVectorId] = useState(activeId);
  const [insertId, setInsertId] = useState(documents.find((d) => d.id !== activeId)?.id ?? '');
  const [first, setFirst] = useState('EcoRI');
  const [second, setSecond] = useState('BamHI');
  const [name, setName] = useState('pProduct');
  const [error, setError] = useState<string | null>(null);

  const vector = documents.find((d) => d.id === vectorId);
  const insert = documents.find((d) => d.id === insertId);
  const enzymes = [enzymeByName(first), enzymeByName(second)].filter((e): e is Enzyme => e !== undefined);
  const ready = vector !== undefined && insert !== undefined && enzymes.length > 0 && vector.id !== insert.id;

  const run = () => {
    if (!vector || !insert) return;
    const outcome = restrictionClone(vector, insert, enzymes, name.trim() || 'pProduct');
    if (!outcome) {
      setError('No insert fragment has ends that fit the vector. Check that both enzymes cut each sequence.');
      return;
    }
    onDone(outcome.result, outcome.note);
    onClose();
  };

  return (
    <Modal
      title="Restriction cloning"
      onClose={onClose}
      footer={
        <>
          <button className={buttonClass} onClick={onClose}>Cancel</button>
          <button className={primaryButtonClass} disabled={!ready} onClick={run}>Clone</button>
        </>
      }
    >
      <p className="mb-3 opacity-65">
        Both sequences are cut with the chosen enzymes. The largest vector piece becomes the backbone, and the
        insert is placed in whichever orientation its ends allow.
      </p>
      <div className="grid grid-cols-2 gap-3">
        <label className="block">
          <span className="mb-1 block opacity-65">Vector</span>
          <select className={inputClass} value={vectorId} onChange={(e) => setVectorId(e.target.value)}>
            {documents.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
          </select>
        </label>
        <label className="block">
          <span className="mb-1 block opacity-65">Insert</span>
          <select className={inputClass} value={insertId} onChange={(e) => setInsertId(e.target.value)}>
            <option value="">Choose a sequence</option>
            {documents.filter((d) => d.id !== vectorId).map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
          </select>
        </label>
        <label className="block">
          <span className="mb-1 block opacity-65">First enzyme</span>
          <input className={inputClass} value={first} onChange={(e) => setFirst(e.target.value)} />
        </label>
        <label className="block">
          <span className="mb-1 block opacity-65">Second enzyme</span>
          <input className={inputClass} value={second} onChange={(e) => setSecond(e.target.value)} />
        </label>
      </div>
      <label className="mt-3 block">
        <span className="mb-1 block opacity-65">Name for the product</span>
        <input className={inputClass} value={name} onChange={(e) => setName(e.target.value)} />
      </label>
      {documents.length < 2 && (
        <p className="mt-3 text-coral">Open a second sequence to use as the insert.</p>
      )}
      {error && <p className="mt-3 text-coral">{error}</p>}
    </Modal>
  );
}

/* ------------------------------------------------------------------ *
 * Sanger sequencing reads
 * ------------------------------------------------------------------ */

const BASE_COLORS: Record<string, string> = { A: '#22c3a6', C: '#4fa3f7', G: '#f0a500', T: '#ff6b57' };

/**
 * The four dye traces around one base of a read, which is how a questionable
 * base call is judged: a clean single peak is believable, two peaks under one
 * another are not.
 */
function Chromatogram({ read, centre, span = 12 }: { read: SangerRead; centre: number; span?: number }) {
  const traces = read.traces;
  const peaks = read.peaks;
  if (!traces || !peaks || peaks.length === 0) return null;

  const first = Math.max(0, centre - span);
  const last = Math.min(peaks.length - 1, centre + span);
  const from = Math.max(0, (peaks[first] as number) - 6);
  const to = Math.min(Math.max(traces.A.length, traces.C.length, traces.G.length, traces.T.length), (peaks[last] as number) + 6);
  if (to <= from) return null;

  const width = 560;
  const height = 110;
  const baseline = height - 16;
  let tallest = 1;
  for (const channel of [traces.A, traces.C, traces.G, traces.T]) {
    for (let i = from; i < to; i++) tallest = Math.max(tallest, channel[i] ?? 0);
  }
  const x = (i: number) => ((i - from) / (to - from)) * width;
  const y = (value: number) => baseline - (value / tallest) * (baseline - 6);
  const path = (channel: number[]) => {
    let d = '';
    for (let i = from; i < to; i++) d += `${d === '' ? 'M' : 'L'}${x(i).toFixed(1)},${y(channel[i] ?? 0).toFixed(1)}`;
    return d;
  };

  return (
    <svg width={width} height={height} role="img" aria-label="Chromatogram" className="max-w-full">
      {(['A', 'C', 'G', 'T'] as const).map((base) => (
        <path key={base} d={path(traces[base])} fill="none" stroke={BASE_COLORS[base]} strokeWidth={1.2} opacity={0.9} />
      ))}
      {Array.from({ length: last - first + 1 }, (_, k) => first + k).map((i) => {
        const base = read.seq[i] ?? 'N';
        const at = x(peaks[i] as number);
        const here = i === centre;
        return (
          <g key={i}>
            {here && <rect x={at - 5} y={0} width={10} height={baseline} fill="currentColor" opacity={0.12} />}
            <text
              x={at}
              y={height - 3}
              textAnchor="middle"
              fontSize="10"
              fontWeight={here ? 700 : 400}
              fill={BASE_COLORS[base] ?? 'currentColor'}
            >
              {base}
            </text>
          </g>
        );
      })}
    </svg>
  );
}

/** Three lines of the alignment: plasmid, matches, read. */
function AlignmentStrip({ columns, centre, span = 30 }: { columns: AlignColumn[]; centre: number; span?: number }) {
  const from = Math.max(0, centre - span);
  const to = Math.min(columns.length, centre + span + 1);
  const window = columns.slice(from, to);
  const top = window.map((c) => c.templateBase).join('');
  const middle = window.map((c) => (c.templateBase === c.readBase ? '|' : ' ')).join('');
  const bottom = window.map((c) => c.readBase).join('');
  const first = window.find((c) => c.position !== null);
  return (
    <pre className="mt-2 overflow-x-auto rounded bg-current/5 p-2 font-mono text-[11px] leading-[1.35]">
      {`plasmid ${first ? String(first.position! + 1).padStart(7) : '       '} ${top}\n`}
      {`${' '.repeat(16)}${middle}\n`}
      {`read    ${' '.repeat(7)} ${bottom}`}
    </pre>
  );
}

export function SangerDialog({ doc, onSelect, onSaveAlignment, onClose }: {
  doc: DnaSequence;
  onSelect: (selection: Selection) => void;
  onSaveAlignment: (alignment: MultipleAlignment) => void;
  onClose: () => void;
}) {
  const [reads, setReads] = useState<SangerRead[]>([]);
  const [runName, setRunName] = useState(`${doc.name} sequencing`);
  const [runAt, setRunAt] = useState(new Date().toISOString().slice(0, 10));
  const [problems, setProblems] = useState<string[]>([]);
  const [activeRead, setActiveRead] = useState<string | undefined>(undefined);
  const [activeColumn, setActiveColumn] = useState(0);


  const aligned = useMemo(
    () => reads.map((read) => ({ read, alignment: alignRead(doc, read) })),
    [doc, reads],
  );
  const placed = aligned.filter((r) => r.alignment).map((r) => r.alignment as ReadAlignment);
  const coverage = useMemo(() => coverageOf(doc, placed), [doc, placed]);
  const current = aligned.find((r) => r.read.id === activeRead) ?? aligned.find((r) => r.alignment);

  const coverageSentence = [
    `These reads account for ${formatBases(coverage.covered)} of ${formatBases(doc.seq.length)} bases`,
    ` (${(coverage.fraction * 100).toFixed(0)}%), `,
    coverage.bothStrands === 0 ? 'none of it read on both strands.' : `${formatBases(coverage.bothStrands)} of it read on both strands.`,
    coverage.gaps.length > 0 && coverage.gaps.length <= 6
      ? ` Not covered: ${coverage.gaps.map((g) => `${g.start + 1}\u2013${g.end}`).join(', ')}.`
      : '',
  ].join('');

  const load = async (files: File[]) => {
    const added: SangerRead[] = [];
    const failed: string[] = [];
    for (const file of files) {
      try {
        added.push(parseRead(new Uint8Array(await file.arrayBuffer()), file.name));
      } catch (error) {
        failed.push(`${file.name}: ${error instanceof Error ? error.message : 'could not be read'}`);
      }
    }
    setReads((previous) => [...previous, ...added]);
    setProblems(failed);
    if (added[0]) setActiveRead(added[0].id);
    setActiveColumn(0);
  };

  return (
    <Modal
      title="Sequencing reads"
      wide
      onClose={onClose}
      footer={
        <>
          <button className={buttonClass} onClick={() => { setReads([]); setProblems([]); }} disabled={reads.length === 0}>
            Clear
          </button>
          <button
            className={primaryButtonClass}
            disabled={placed.length === 0}
            onClick={() => {
              onSaveAlignment(alignReadsToTemplate(doc, reads, {
                name: runName.trim() || `${doc.name} sequencing`,
                ...(runAt === '' ? {} : { runAt }),
              }));
              onClose();
            }}
          >
            Keep as an alignment
          </button>
          <button className={buttonClass} onClick={onClose}>Close</button>
        </>
      }
    >
      <p className="mb-3"><span className="mr-2 opacity-60">Align to</span><strong>{doc.name}</strong> · {formatBases(doc.seq.length)} bp</p>
      <FileDrop load={load} compact={!!reads.length} accept=".ab1,.abi,.fa,.fasta,.seq,.txt" formats="AB1, ABI, FASTA, SEQ or TXT · One read per file"/>

      {problems.length > 0 && (
        <ul className="mt-3 text-amber">
          {problems.map((p) => <li key={p}>{p}</li>)}
        </ul>
      )}

      {reads.length > 0 && (
        <>
          <table className="mt-3 w-full border-collapse text-left">
            <thead className="opacity-65">
              <tr>
                <th className="py-1 pr-3 font-medium">Read</th>
                <th className="py-1 pr-3 font-medium">Strand</th>
                <th className="py-1 pr-3 font-medium">On the plasmid</th>
                <th className="py-1 pr-3 font-medium">Identity</th>
                <th className="py-1 font-medium">Differences</th>
              </tr>
            </thead>
            <tbody>
              {aligned.map(({ read, alignment }) => {
                const changes = alignment?.differences.filter((d) => !d.lowQuality).length ?? 0;
                const doubtful = (alignment?.differences.length ?? 0) - changes;
                return (
                  <tr
                    key={read.id}
                    className={`cursor-pointer border-t border-current/10 ${read.id === current?.read.id ? 'bg-current/5' : ''}`}
                    onClick={() => { setActiveRead(read.id); setActiveColumn(0); }}
                  >
                    <td className="py-1 pr-3">{read.name}</td>
                    {alignment ? (
                      <>
                        <td className="py-1 pr-3">{alignment.strand === 1 ? 'top' : 'bottom'}</td>
                        <td className="py-1 pr-3 tabular-nums">
                          <button
                            className="underline decoration-dotted"
                            onClick={(e) => {
                              e.stopPropagation();
                              onSelect({ start: alignment.start, end: alignment.end, strand: alignment.strand });
                            }}
                          >
                            {`${alignment.start + 1}\u2013${alignment.end}`}
                          </button>
                        </td>
                        <td className="py-1 pr-3 tabular-nums">{`${(alignment.identity * 100).toFixed(1)}%`}</td>
                        <td className="py-1">
                          {changes === 0 ? 'none' : changes}
                          {doubtful > 0 ? ` (${doubtful} doubtful)` : ''}
                        </td>
                      </>
                    ) : (
                      <td className="py-1 text-amber" colSpan={4}>
                        {`${formatBases(read.seq.length)} read, no match on ${doc.name}`}
                      </td>
                    )}
                  </tr>
                );
              })}
            </tbody>
          </table>

          <p className="mt-3 opacity-65">{coverageSentence}</p>

          <div className="mt-3 flex flex-wrap items-end gap-3 border-t border-current/10 pt-3">
            <label className="block">
              <span className="mb-1 block opacity-65">Name this run</span>
              <input className={inputClass} value={runName} onChange={(e) => setRunName(e.target.value)} />
            </label>
            <label className="block">
              <span className="mb-1 block opacity-65">Sequencing run date</span>
              <input className={inputClass} type="date" value={runAt} onChange={(e) => setRunAt(e.target.value)} />
            </label>
            <p className="opacity-65">Kept alignments live under the Alignments tab.</p>
          </div>
        </>
      )}

      {current?.alignment && (
        <div className="mt-4 border-t border-current/10 pt-3">
          <h3 className="mb-1 font-semibold">{current.read.name}</h3>
          <p className="opacity-65">{describeAlignment(current.alignment)}</p>

          {current.alignment.differences.length === 0 ? (
            <p className="mt-2">This read matches the plasmid exactly over the stretch it covers.</p>
          ) : (
            <table className="mt-2 w-full border-collapse text-left">
              <thead className="opacity-65">
                <tr>
                  <th className="py-1 pr-3 font-medium">Position</th>
                  <th className="py-1 pr-3 font-medium">Change</th>
                  <th className="py-1 pr-3 font-medium">Quality</th>
                  <th className="py-1 font-medium" />
                </tr>
              </thead>
              <tbody>
                {current.alignment.differences.slice(0, 40).map((d, i) => {
                  const column = current.alignment
                    ? current.alignment.columns.findIndex(
                        (c) => c.position === d.position && c.readIndex === d.readIndex,
                      )
                    : -1;
                  return (
                    <tr key={`${d.position}-${d.readIndex}-${i}`} className="border-t border-current/10">
                      <td className="py-1 pr-3 tabular-nums">{d.position + 1}</td>
                      <td className="py-1 pr-3 font-mono">
                        {d.kind === 'mismatch'
                          ? `${d.templateBase} \u2192 ${d.readBase}`
                          : d.kind === 'deletion'
                            ? `${d.templateBase} missing from the read`
                            : `${d.readBase} extra in the read`}
                      </td>
                      <td className="py-1 pr-3 tabular-nums">
                        {d.quality === null ? '\u2014' : d.quality}
                        {d.lowQuality ? ' (doubtful)' : ''}
                      </td>
                      <td className="py-1">
                        <button
                          className={buttonClass}
                          onClick={() => {
                            setActiveRead(current.read.id);
                            if (column >= 0) setActiveColumn(column);
                            onSelect({ start: d.position, end: d.position + 1, strand: 1 });
                          }}
                        >
                          Look
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}

          <AlignmentStrip columns={current.alignment.columns} centre={activeColumn} />
          {current.read.traces && (
            <Chromatogram
              read={current.read}
              centre={current.alignment.columns[activeColumn]?.readIndex ?? 0}
            />
          )}
        </div>
      )}
    </Modal>
  );
}

/* ------------------------------------------------------------------ *
 * CRISPR guides
 * ------------------------------------------------------------------ */

export function CrisprDialog({ doc, documents, selection, onAdd, onSelect, onClose }: {
  doc: DnaSequence;
  documents: DnaSequence[];
  selection?: Selection;
  onAdd: (features: Array<Omit<Feature, 'id'>>) => void;
  onSelect: (selection: Selection) => void;
  onClose: () => void;
}) {
  const [nucleaseName, setNucleaseName] = useState(NUCLEASES[0]?.name ?? 'SpCas9');
  const [regionOnly, setRegionOnly] = useState(Boolean(selection));
  const [chosen, setChosen] = useState<Set<string>>(new Set());

  const nuclease = NUCLEASES.find((n) => n.name === nucleaseName) ?? (NUCLEASES[0] as Nuclease);
  const region = regionOnly && selection ? selection : undefined;

  const guides = useMemo(() => {
    const candidates = findGuides(doc, {
      nuclease,
      from: region?.start,
      to: region?.end,
      limit: 40,
    });
    return findOffTargets(candidates, documents, nuclease, 3, doc.id)
      .sort((a, b) => b.specificity - a.specificity || b.score - a.score);
  }, [doc, documents, nuclease, region?.start, region?.end]);

  const toggle = (id: string) => {
    setChosen((previous) => {
      const next = new Set(previous);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const add = () => {
    const picked = guides.filter((g) => chosen.has(g.id));
    onAdd(picked.map((g, i) => ({
      name: `${nuclease.name} guide ${i + 1}`,
      type: 'misc_feature',
      start: g.start,
      end: g.end,
      strand: g.strand,
      notes: { spacer: g.spacer, pam: g.pam, score: String(g.score), specificity: String(g.specificity) },
    })));
    onClose();
  };

  return (
    <Modal
      title="CRISPR guides"
      wide
      onClose={onClose}
      footer={
        <>
          <button className={buttonClass} onClick={onClose}>Cancel</button>
          <button className={primaryButtonClass} disabled={chosen.size === 0} onClick={add}>
            {`Add ${chosen.size} as feature${chosen.size === 1 ? '' : 's'}`}
          </button>
        </>
      }
    >
      <div className="mb-3 flex flex-wrap items-end gap-4">
        <label className="block">
          <span className="mb-1 block opacity-65">Nuclease</span>
          <select className={inputClass} value={nucleaseName} onChange={(e) => setNucleaseName(e.target.value)}>
            {NUCLEASES.map((n) => <option key={n.name} value={n.name}>{`${n.name} (${n.pam})`}</option>)}
          </select>
        </label>
        {selection && (
          <label className="flex items-center gap-2">
            <input type="checkbox" checked={regionOnly} onChange={() => setRegionOnly((v) => !v)} />
            <span>{`Only cut inside ${selection.start + 1}\u2013${selection.end}`}</span>
          </label>
        )}
      </div>

      <p className="mb-3 opacity-65">{nuclease.note}</p>

      {guides.length === 0 ? (
        <p className="text-amber">No PAM site for {nuclease.name} in that stretch.</p>
      ) : (
        <table className="w-full border-collapse text-left">
          <thead className="opacity-65">
            <tr>
              <th className="w-6 py-1" />
              <th className="py-1 pr-3 font-medium">Spacer (5&rsquo; to 3&rsquo;)</th>
              <th className="py-1 pr-3 font-medium">PAM</th>
              <th className="py-1 pr-3 font-medium">Cuts at</th>
              <th className="py-1 pr-3 font-medium">GC</th>
              <th className="py-1 pr-3 font-medium">Guide score</th>
              <th className="py-1 font-medium">Specificity</th>
            </tr>
          </thead>
          <tbody>
            {guides.map((guide) => (
              <tr key={guide.id} className="border-t border-current/10 align-top">
                <td className="py-1">
                  <input type="checkbox" checked={chosen.has(guide.id)} onChange={() => toggle(guide.id)} />
                </td>
                <td className="py-1 pr-3 font-mono">
                  {guide.spacer}
                  {guide.warnings.length > 0 && (
                    <div className="mt-0.5 font-sans text-amber">{guide.warnings.join(' ')}</div>
                  )}
                </td>
                <td className="py-1 pr-3 font-mono">{guide.pam}</td>
                <td className="py-1 pr-3 tabular-nums">
                  <button
                    className="underline decoration-dotted"
                    onClick={() => onSelect({ start: guide.start, end: guide.end, strand: guide.strand })}
                  >
                    {`${guide.cutSite + 1} ${guide.strand === 1 ? '\u2192' : '\u2190'}`}
                  </button>
                </td>
                <td className="py-1 pr-3 tabular-nums">{`${(guide.gc * 100).toFixed(0)}%`}</td>
                <td className="py-1 pr-3 tabular-nums">{guide.score}</td>
                <td className="py-1 tabular-nums">
                  {guide.specificity}
                  {guide.offTargets.length > 0 && (
                    <span className="opacity-65">
                      {` (${guide.offTargets.length} other site${guide.offTargets.length === 1 ? '' : 's'})`}
                    </span>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}

      <p className="mt-3 opacity-65">
        The guide score comes from stated rules: GC content, runs of T that end transcription from a
        U6 promoter, long runs of one base, the seed next to the PAM, and whether the spacer folds
        back on itself. Specificity counts other sites the same guide could cut
        {` in the ${documents.length} sequence${documents.length === 1 ? '' : 's'} you have open`}
        , weighting a mismatch next to the PAM far more heavily than one at the far end. There is no
        genome in the app, so a guide meant for cells still needs a genome-wide check.
      </p>
    </Modal>
  );
}

/* ------------------------------------------------------------------ *
 * Gibson and Golden Gate assembly
 * ------------------------------------------------------------------ */

export type AssemblyMode = 'gibson' | 'goldenGate';

export function AssemblyDialog({ documents, mode: initialMode, onOpen, onClose }: {
  documents: DnaSequence[];
  mode: AssemblyMode;
  onOpen: (doc: DnaSequence) => void;
  onClose: () => void;
}) {
  const [mode, setMode] = useState<AssemblyMode>(initialMode);
  const [enzymeName, setEnzymeName] = useState(TYPE_IIS[0]?.name ?? 'BsaI');
  const [picked, setPicked] = useState<string[]>(() => documents.filter((d) => d.topology === 'linear').slice(0, 6).map((d) => d.id));

  const fragments = picked
    .map((id) => documents.find((d) => d.id === id))
    .filter((d): d is DnaSequence => d !== undefined);
  const enzyme = TYPE_IIS.find((e) => e.name === enzymeName) ?? (TYPE_IIS[0] as Enzyme);

  const gibson = useMemo(() => (mode === 'gibson' ? planGibson(fragments) : undefined), [mode, picked.join(','), documents]);
  const golden = useMemo(
    () => (mode === 'goldenGate' ? planGoldenGate(fragments, enzyme) : undefined),
    [mode, enzymeName, picked.join(','), documents],
  );
  const primers = useMemo(
    () => (mode === 'gibson' && fragments.length >= 2 ? assemblyPrimers(fragments) : []),
    [mode, picked.join(','), documents],
  );

  const product = mode === 'gibson' ? gibson?.product : golden?.product;
  const problems = (mode === 'gibson' ? gibson?.problems : golden?.problems) ?? [];

  const toggle = (id: string) => {
    setPicked((previous) => (previous.includes(id) ? previous.filter((p) => p !== id) : [...previous, id]));
  };

  return (
    <Modal
      title={mode === 'gibson' ? 'Gibson assembly' : 'Golden Gate assembly'}
      wide
      onClose={onClose}
      footer={
        <>
          <button className={buttonClass} onClick={onClose}>Cancel</button>
          <button
            className={primaryButtonClass}
            disabled={!product}
            onClick={() => { if (product) { onOpen(product); onClose(); } }}
          >
            Open the product
          </button>
        </>
      }
    >
      <div className="mb-3 flex flex-wrap items-end gap-4">
        <label className="block">
          <span className="mb-1 block opacity-65">Method</span>
          <select className={inputClass} value={mode} onChange={(e) => setMode(e.target.value as AssemblyMode)}>
            <option value="gibson">Gibson, joining shared ends</option>
            <option value="goldenGate">Golden Gate, joining overhangs</option>
          </select>
        </label>
        {mode === 'goldenGate' && (
          <label className="block">
            <span className="mb-1 block opacity-65">Enzyme</span>
            <select className={inputClass} value={enzymeName} onChange={(e) => setEnzymeName(e.target.value)}>
              {TYPE_IIS.map((e) => <option key={e.name} value={e.name}>{`${e.name} (${e.site})`}</option>)}
            </select>
          </label>
        )}
      </div>

      <p className="mb-2 opacity-65">
        {mode === 'gibson'
          ? 'Tick the fragments to join. The first one sets the direction, as a vector backbone would, and the rest are turned round if they fit better that way.'
          : 'Tick the fragments to join. Each needs one site for the enzyme at each end, pointing inwards, and none in between.'}
      </p>

      <ul className="mb-3">
        {documents.map((d) => (
          <li key={d.id} className="py-0.5">
            <label className="flex items-center gap-2">
              <input type="checkbox" checked={picked.includes(d.id)} onChange={() => toggle(d.id)} />
              <span>{d.name}</span>
              <span className="opacity-65">{`${formatBases(d.seq.length)} bp, ${d.topology}`}</span>
            </label>
          </li>
        ))}
      </ul>

      {problems.length > 0 && (
        <ul className="mb-3 text-amber">
          {problems.map((p) => <li key={p} className="py-0.5">{p}</li>)}
        </ul>
      )}

      {mode === 'gibson' && gibson?.ok && (
        <>
          <h3 className="mb-1 font-semibold">In this order</h3>
          <table className="mb-3 w-full border-collapse text-left">
            <thead className="opacity-65">
              <tr>
                <th className="py-1 pr-3 font-medium">Fragment</th>
                <th className="py-1 pr-3 font-medium">Direction</th>
                <th className="py-1 pr-3 font-medium">Length</th>
                <th className="py-1 font-medium">Shared end with the next</th>
              </tr>
            </thead>
            <tbody>
              {gibson.order.map((placed, i) => {
                const overlap = gibson.overlaps.find((o) => o.from === i);
                return (
                  <tr key={placed.id} className="border-t border-current/10">
                    <td className="py-1 pr-3">{placed.name}</td>
                    <td className="py-1 pr-3">{placed.flipped ? 'reversed' : 'as given'}</td>
                    <td className="py-1 pr-3 tabular-nums">{`${formatBases(placed.seq.length)} bp`}</td>
                    <td className="py-1 font-mono">
                      {overlap ? `${overlap.length} bp ${overlap.sequence.slice(0, 12)}…` : '\u2014'}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          <p className="mb-3">
            {`The product is ${formatBases(gibson.product?.seq.length ?? 0)} bp and ${gibson.circular ? 'circular' : 'linear'}.`}
          </p>
        </>
      )}

      {mode === 'gibson' && !gibson?.ok && primers.length > 0 && (
        <>
          <h3 className="mb-1 font-semibold">Primers that would add the shared ends</h3>
          <p className="mb-2 opacity-65">
            Each primer carries a 5&rsquo; tail copied from the fragment it has to meet, in the order you
            ticked them. Amplify each fragment with its pair and the products will overlap.
          </p>
          <table className="w-full border-collapse text-left">
            <thead className="opacity-65">
              <tr>
                <th className="py-1 pr-3 font-medium">Primer</th>
                <th className="py-1 pr-3 font-medium">Sequence (tail, then the part that anneals)</th>
                <th className="py-1 font-medium">Tm</th>
              </tr>
            </thead>
            <tbody>
              {primers.flatMap((pair) => [pair.forward, pair.reverse].map((primer) => (
                <tr key={primer.name} className="border-t border-current/10">
                  <td className="py-1 pr-3">{primer.name}</td>
                  <td className="py-1 pr-3 font-mono break-all">
                    <span className="opacity-60">{primer.tail}</span>
                    {primer.anneal}
                  </td>
                  <td className="py-1 tabular-nums">{`${primer.tm.toFixed(1)} \u00b0C`}</td>
                </tr>
              )))}
            </tbody>
          </table>
        </>
      )}

      {mode === 'goldenGate' && golden && golden.order.length > 0 && (
        <>
          <h3 className="mb-1 font-semibold">In this order</h3>
          <table className="mb-3 w-full border-collapse text-left">
            <thead className="opacity-65">
              <tr>
                <th className="py-1 pr-3 font-medium">Piece</th>
                <th className="py-1 pr-3 font-medium">Direction</th>
                <th className="py-1 pr-3 font-medium">Length</th>
                <th className="py-1 pr-3 font-medium">Left overhang</th>
                <th className="py-1 font-medium">Right overhang</th>
              </tr>
            </thead>
            <tbody>
              {golden.order.map((p) => (
                <tr key={p.fragmentId} className="border-t border-current/10">
                  <td className="py-1 pr-3">{p.fragmentName}</td>
                  <td className="py-1 pr-3">{p.flipped ? 'reversed' : 'as given'}</td>
                  <td className="py-1 pr-3 tabular-nums">{`${formatBases(p.length)} bp`}</td>
                  <td className="py-1 pr-3 font-mono">{p.leftOverhang}</td>
                  <td className="py-1 font-mono">{p.rightOverhang}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {golden.product && (
            <p className="mb-3">
              {`The product is ${formatBases(golden.product.seq.length)} bp and ${golden.circular ? 'circular' : 'linear'}.`}
            </p>
          )}
        </>
      )}
    </Modal>
  );
}

/* ------------------------------------------------------------------ *
 * Comparing sequences to each other
 * ------------------------------------------------------------------ */

export function CompareDialog({ documents, onSave, onClose }: {
  documents: DnaSequence[];
  onSave: (alignment: MultipleAlignment) => void;
  onClose: () => void;
}) {
  const [picked, setPicked] = useState<string[]>(() => documents.slice(0, 2).map((d) => d.id));
  const [files,setFiles]=useState<DnaSequence[]>([]);
  const [issues,setIssues]=useState<string[]>([]);
  const [filter,setFilter]=useState('');
  const available=[...files,...documents];
  async function load(incoming:File[]){
    const added:DnaSequence[]=[];
    const errors:string[]=[];
    for(const file of incoming){
      try{
        if(/\.ligate$/i.test(file.name)){
          const record=readRecord(await file.text());
          if(record.kind==='notebook'||record.kind==='protein')throw Error();
          added.push({...record,id:newId('loaded')});
        }else{
          const result=await importFile(file.name,new Uint8Array(await file.arrayBuffer()));
          if(!result.dna.length)throw Error();
          added.push(...result.dna.map(d=>({...d,id:newId('loaded')})));
          errors.push(...result.problems);
        }
      }catch{errors.push('Could not read a DNA or RNA sequence from '+file.name);}
    }
    setIssues(errors);
    setFiles(previous=>[...previous,...added]);
    setPicked(previous=>[...previous,...added.map(d=>d.id)]);
  }
  const [name, setName] = useState('');
  const [runAt, setRunAt] = useState('');
  const [working, setWorking] = useState(false);

  const chosen = picked
    .map((id) => available.find((d) => d.id === id))
    .filter((d): d is DnaSequence => d !== undefined);
  const total = chosen.reduce((sum, d) => sum + d.seq.length, 0);

  const run = () => {
    setWorking(true);
    const alignment = progressiveMsa(
      chosen.map((d) => ({ id: d.id, name: d.name, seq: d.seq })),
      { ...(name.trim() === '' ? {} : { name: name.trim() }), ...(runAt === '' ? {} : { runAt }) },
    );
    setWorking(false);
    onSave(alignment);
    onClose();
  };

  return (
    <Modal
      title="Compare sequences"
      wide
      onClose={onClose}
      footer={
        <>
          <button className={buttonClass} onClick={onClose}>Cancel</button>
          <button className={primaryButtonClass} disabled={chosen.length < 2 || working} onClick={run}>
            {working ? 'Aligning…' : 'Align them'}
          </button>
        </>
      }
    >
      <FileDrop load={load} compact={!!files.length} accept={[...OPENABLE_EXTENSIONS,'.ligate'].join(',')} formats="FASTA, GenBank, SnapGene, Ligate and other sequence files"/>
      {issues.map((issue,i)=><p role="alert" key={i}>{issue}</p>)}
      <div className="mb-2 flex items-center justify-between gap-2">
        <strong>Sequences · {chosen.length} selected</strong>
        <input className={inputClass+' max-w-52'} type="search" aria-label="Find sequences" value={filter} onChange={e=>setFilter(e.target.value)} placeholder="Search project and files"/>
      </div>
      <ul className="mb-3 max-h-44 divide-y divide-current/10 overflow-auto">
        {available.filter(d=>d.name.toLowerCase().includes(filter.toLowerCase())).map((d) => (
          <li key={d.id} className="py-0.5">
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={picked.includes(d.id)}
                onChange={() => setPicked((previous) =>
                  previous.includes(d.id) ? previous.filter((p) => p !== d.id) : [...previous, d.id])}
              />
              <span>{d.name}</span>
              <span className="ml-auto opacity-60">{files.includes(d)?'File':'Project'}</span>
              <span className="opacity-65">{`${formatBases(d.seq.length)} bp`}</span>
            </label>
          </li>
        ))}
      </ul>

      <div className="mb-3 flex flex-wrap items-end gap-3">
        <label className="block">
          <span className="mb-1 block opacity-65">Name this alignment</span>
          <input className={inputClass} value={name} placeholder="optional" onChange={(e) => setName(e.target.value)} />
        </label>
        <label className="block">
          <span className="mb-1 block opacity-65">Sequencing run date</span>
          <input className={inputClass} type="date" value={runAt} onChange={(e) => setRunAt(e.target.value)} />
        </label>
      </div>

      {total > 8000 && (
        <p className="text-amber">
          {`That is ${formatBases(total)} bases in all. A full alignment compares every base with every `}
          other, so this may take a few seconds; sequences over 5,000 bases are left out.
        </p>
      )}
    </Modal>
  );
}

/* ------------------------------------------------------------------ *
 * Codon optimisation
 * ------------------------------------------------------------------ */

export function CodonDialog({ doc, documents, selection, onOpen, onClose }: {
  doc: DnaSequence;
  documents: DnaSequence[];
  selection?: Selection;
  onOpen: (doc: DnaSequence) => void;
  onClose: () => void;
}) {
  const codingFeatures = doc.features.filter((f) => f.type === 'CDS');
  const [regionId, setRegionId] = useState<string>(() =>
    selection ? 'selection' : (codingFeatures[0]?.id ?? 'whole'));
  const [referenceKind, setReferenceKind] = useState<'measured' | 'pasted'>('measured');
  const [referenceIds, setReferenceIds] = useState<string[]>(() => documents.map((d) => d.id));
  const [table, setTable] = useState('');
  const [avoidNames, setAvoidNames] = useState('');

  const region = useMemo(() => {
    if (regionId === 'selection' && selection) {
      return { label: `the selection, ${selection.start + 1}\u2013${selection.end}`, seq: subsequence(doc, selection.start, selection.end) };
    }
    const feature = codingFeatures.find((f) => f.id === regionId);
    if (feature) {
      const slice = subsequence(doc, feature.start, feature.end);
      return { label: feature.name, seq: feature.strand === 1 ? slice : reverseComplement(slice) };
    }
    return { label: `the whole of ${doc.name}`, seq: doc.seq };
  }, [doc, regionId, selection?.start, selection?.end]);

  const references = documents.filter((d) => referenceIds.includes(d.id));
  const usage = useMemo(
    () => (referenceKind === 'pasted' ? parseCodonTable(table) : usageFromSequences(references)),
    [referenceKind, table, referenceIds.join(','), documents],
  );

  const { avoid, unknown } = useMemo(() => {
    const names = avoidNames.split(/[,\s]+/).map((n) => n.trim()).filter((n) => n !== '');
    const found: Enzyme[] = [];
    const missing: string[] = [];
    for (const name of names) {
      const enzyme = enzymeByName(name);
      if (enzyme) found.push(enzyme);
      else missing.push(name);
    }
    return { avoid: found, unknown: missing };
  }, [avoidNames]);

  const result = useMemo(
    () => optimizeCoding(region.seq, { usage, avoid }),
    [region.seq, usage, avoidNames],
  );

  const open = () => {
    onOpen({
      id: newId('seq'),
      name: `${region.label === doc.name ? doc.name : region.label} optimised`,
      seq: result.seq,
      topology: 'linear',
      features: [],
      primers: [],
      history: [
        {
          id: newId('step'),
          kind: 'codon-optimisation',
          description:
            `Codon optimised against ${usage.source}: ${result.changed} of ${Math.floor(region.seq.length / 3)} codons rewritten, ` +
            `adaptation index ${result.caiBefore.toFixed(2)} to ${result.caiAfter.toFixed(2)}.`,
          at: new Date().toISOString(),
          parents: [doc.id],
        },
      ],
    });
    onClose();
  };

  return (
    <Modal
      title="Codon optimisation"
      wide
      onClose={onClose}
      footer={
        <>
          <button className={buttonClass} onClick={onClose}>Cancel</button>
          <button className={primaryButtonClass} disabled={usage.totalCodons === 0} onClick={open}>
            Open the optimised sequence
          </button>
        </>
      }
    >
      <div className="mb-3 flex flex-wrap items-end gap-4">
        <label className="block">
          <span className="mb-1 block opacity-65">Rewrite</span>
          <select className={inputClass} value={regionId} onChange={(e) => setRegionId(e.target.value)}>
            {selection && <option value="selection">{`The selection, ${selection.start + 1}\u2013${selection.end}`}</option>}
            {codingFeatures.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
            <option value="whole">{`The whole of ${doc.name}`}</option>
          </select>
        </label>
        <label className="block">
          <span className="mb-1 block opacity-65">Host codon usage</span>
          <select className={inputClass} value={referenceKind} onChange={(e) => setReferenceKind(e.target.value as 'measured' | 'pasted')}>
            <option value="measured">Measured from sequences I have open</option>
            <option value="pasted">From a table I paste in</option>
          </select>
        </label>
      </div>

      <p className="mb-3 opacity-65">
        No codon usage table ships with Ligate. Published tables are counts over somebody&rsquo;s own set of
        genes, and a table invented from memory would be worse than none, so the numbers come from
        sequences you have open or from a table you paste in.
      </p>

      {referenceKind === 'measured' ? (
        <ul className="mb-3">
          {documents.map((d) => (
            <li key={d.id} className="py-0.5">
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={referenceIds.includes(d.id)}
                  onChange={() => setReferenceIds((previous) =>
                    previous.includes(d.id) ? previous.filter((p) => p !== d.id) : [...previous, d.id])}
                />
                <span>{d.name}</span>
                <span className="opacity-65">
                  {`${d.features.filter((f) => f.type === 'CDS').length} coding region${d.features.filter((f) => f.type === 'CDS').length === 1 ? '' : 's'}`}
                </span>
              </label>
            </li>
          ))}
        </ul>
      ) : (
        <label className="mb-3 block">
          <span className="mb-1 block opacity-65">
            One codon and one number per line, in any of the usual forms: a fraction, a count, or
            occurrences per thousand. U is read as T.
          </span>
          <textarea
            className={`${inputClass} h-24 font-mono`}
            value={table}
            placeholder={'UUU 22.4\nUUC 16.6\nGCU 12.3'}
            onChange={(e) => setTable(e.target.value)}
          />
        </label>
      )}

      <label className="mb-3 block">
        <span className="mb-1 block opacity-65">Enzyme sites to keep out, by name, separated by commas</span>
        <input className={inputClass} value={avoidNames} placeholder="EcoRI, BsaI" onChange={(e) => setAvoidNames(e.target.value)} />
      </label>
      {unknown.length > 0 && <p className="mb-3 text-amber">{`Not an enzyme Ligate knows: ${unknown.join(', ')}.`}</p>}

      {usage.totalCodons === 0 ? (
        <p className="text-amber">
          {referenceKind === 'pasted'
            ? 'No codons were found in that table.'
            : 'Those sequences have no coding regions to measure. Tick another, or paste a table.'}
        </p>
      ) : (
        <>
          <table className="mb-3 w-full border-collapse text-left">
            <thead className="opacity-65">
              <tr>
                <th className="py-1 pr-3 font-medium" />
                <th className="py-1 pr-3 font-medium">Before</th>
                <th className="py-1 font-medium">After</th>
              </tr>
            </thead>
            <tbody>
              <tr className="border-t border-current/10">
                <td className="py-1 pr-3">Adaptation index</td>
                <td className="py-1 pr-3 tabular-nums">{result.caiBefore.toFixed(2)}</td>
                <td className="py-1 tabular-nums">{result.caiAfter.toFixed(2)}</td>
              </tr>
              <tr className="border-t border-current/10">
                <td className="py-1 pr-3">GC content</td>
                <td className="py-1 pr-3 tabular-nums">{`${(result.gcBefore * 100).toFixed(0)}%`}</td>
                <td className="py-1 tabular-nums">{`${(result.gcAfter * 100).toFixed(0)}%`}</td>
              </tr>
              <tr className="border-t border-current/10">
                <td className="py-1 pr-3">Codons rewritten</td>
                <td className="py-1 pr-3 tabular-nums">&mdash;</td>
                <td className="py-1 tabular-nums">{`${result.changed} of ${Math.floor(region.seq.length / 3)}`}</td>
              </tr>
            </tbody>
          </table>

          <p className="mb-2 opacity-65">
            {`Measured against ${usage.source}, ${formatBases(usage.totalCodons)} codons. The protein is unchanged.`}
          </p>

          {result.warnings.length > 0 && (
            <ul className="mb-2 text-amber">
              {result.warnings.map((w) => <li key={w} className="py-0.5">{w}</li>)}
            </ul>
          )}

          <pre className="max-h-32 overflow-auto rounded bg-current/5 p-2 font-mono text-[11px] break-all whitespace-pre-wrap">
            {result.seq}
          </pre>
        </>
      )}
    </Modal>
  );
}

/**
 * Confirming a change to the bases: the bases being put in
 * are shown first, and Enter commits them. Typing carries on in the box, so a
 * base typed on the sequence is the first letter of what lands here.
 */
export function EditBasesDialog({ mode, doc, start, end, initial, onClose, onApply }: {
  mode: 'insert' | 'replace' | 'delete' | 'cut';
  doc: DnaSequence;
  start: number;
  end: number;
  initial: string;
  onClose: () => void;
  onApply: (start: number, end: number, bases: string) => void;
}) {
  const [bases, setBases] = useState(initial);
  const removed = end - start;
  const clean = normalizeSeq(bases);
  const removing=mode==='delete'||mode==='cut';
  const [writing,setWriting]=useState(false);
  const [error,setError]=useState('');
  const apply = async () => {
    if (writing || (!removing && clean === '')) return;
    if(mode==='cut'){
      const text=subsequence(doc,start,end);
      setWriting(true);
      try{await navigator.clipboard.writeText(text);}
      catch{setWriting(false);setError('Could not copy to the clipboard. No bases were removed.');return;}
      if(useStore.getState().active()!==doc){
        setWriting(false);setError('The sequence changed. No bases were removed.');return;
      }
      copied(text);
    }
    onApply(start, end, removing ? '' : clean);
    onClose();
  };

  const title = mode==='cut'?'Cut bases?':mode === 'delete'
    ? `Delete ${removed.toLocaleString('en-US')} base${removed === 1 ? '' : 's'}?`
    : mode === 'replace'
      ? `Replace bases ${start + 1}\u2013${end>doc.seq.length?end-doc.seq.length:end}?`
      : `Insert bases at ${start + 1}?`;

  return (
    <Modal
      title={title}
      onClose={()=>{if(!writing)onClose();}}
      footer={
        <>
          <button className={buttonClass} disabled={writing} onClick={onClose}>Cancel</button>
          <button className={primaryButtonClass} autoFocus={removing} disabled={writing||(!removing && clean === '')} onClick={apply}>
            {mode==='cut'?'Cut':mode === 'delete' ? 'Delete' : 'Enter'}
          </button>
        </>
      }
    >
      {error&&<p role="alert" className="mb-2 text-red-600">{error}</p>}
      {end>doc.seq.length&&<p className="mb-3 font-semibold">This selection crosses the origin. The first remaining base becomes position 1.</p>}
      {removing ? (
        <>
          <p className="mb-2 opacity-70">
            {`Bases ${start + 1}\u2013${end>doc.seq.length?end-doc.seq.length:end} of ${doc.name} will be ${mode==='cut'?'copied to the clipboard and removed':'removed'}. Annotations move with the bases, and the change can be undone.`}
          </p>
          <p className="seq-mono break-all rounded bg-current/5 p-2">{preview(subsequence(doc,start,end))}</p>
        </>
      ) : (
        <>
          <p className="mb-2 opacity-70">
            {mode === 'replace'
              ? `The ${removed.toLocaleString('en-US')} selected base${removed === 1 ? '' : 's'} of ${doc.name} will be replaced. Press Enter to confirm.`
              : `These bases go into ${doc.name} at position ${start + 1}. Press Enter to confirm.`}
          </p>
          <textarea
            className={`${inputClass} seq-mono h-24`}
            autoFocus
            value={bases}
            onChange={(e) => setBases(e.target.value.toUpperCase())}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                apply();
              }
            }}
          />
          <p className="mt-2 opacity-55">{`${clean.length.toLocaleString('en-US')} bases`}</p>
        </>
      )}
    </Modal>
  );
}

/** A long stretch of bases shortened in the middle, so the box stays readable. */
function preview(seq: string): string {
  return seq.length <= 180 ? seq : `${seq.slice(0, 90)} … ${seq.slice(-90)}`;
}
