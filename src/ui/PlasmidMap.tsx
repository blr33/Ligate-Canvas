import {ArcMap} from './ArcMap';
import {useZoom} from './Zoom';
import {useStore} from '../state/store';
import type { Tracks } from './Visibility';
import { useMapDrag } from './useMapDrag';
import { useMemo, useRef, useLayoutEffect, useState } from 'react';
import type { CutSite } from '../core/enzymes';
import { groupByEnzyme } from '../core/enzymes';
import type { DnaSequence, Feature } from '../core/types';
import { featureColor } from '../core/types';
import type { Selection } from '../state/store';
import { mapTicks, angleFor, arcArrowPath, formatBases, layoutLabels, polar } from './geometry';

interface Props {
  tracks: Tracks;
  doc: DnaSequence;
  cutSites: CutSite[];
  onlyUniqueCutters: boolean;
  selection: Selection | null;
  onSelect: (selection: Selection | null, extend?: boolean) => void;
}

const SIZE = 620;
const CX = SIZE / 2;
const CY = SIZE / 2;
const BACKBONE = 170;
const TRACK = 16;

export default function PlasmidMap({ tracks, doc, cutSites, onlyUniqueCutters, selection, onSelect }: Props) {
  const n = doc.seq.length;
  const circular = doc.topology === 'circular';
  const rotation=useStore(s=>circular?s.rotation:0);
  const viewport=useRef<HTMLDivElement>(null);
  const {zoom,controls}=useZoom(viewport,'zoom',circular);

  const arc=circular && zoom>=2;
  const visibleSites = useMemo(() => {
    if (!onlyUniqueCutters) return cutSites;
    const grouped = groupByEnzyme(cutSites);
    return [...grouped.values()].filter((list) => list.length === 1).flat();
  }, [cutSites, onlyUniqueCutters]);

  const rings = useMemo(() => assignRings(doc.features, n), [doc.features, n]);

  const featureLabels = useMemo(
    () =>
      arc?[]:layoutLabels(
        doc.features.map((f) => ({ item: f, angle: angleFor((f.start + f.end) / 2, n)+rotation })),
        CY,
        BACKBONE + 40,
        15,
        { top: 24, bottom: SIZE - 24 },
      ),
    [doc.features, n,rotation,arc],
  );

  const siteLabels = useMemo(
    () =>
      arc?[]:layoutLabels(
        visibleSites.map((s) => ({ item: s, angle: angleFor(s.topCut, n)+rotation })),
        CY,
        BACKBONE + 92,
        14,
        { top: 16, bottom: SIZE - 16 },
      ),
    [visibleSites, n,rotation,arc],
  );

  // Measure the labels as drawn, including the outward-facing text anchors.
  const [padding, setPadding] = useState(100);
  const center=useRef({x:.5,y:.5});
  useLayoutEffect(()=>{
    const el=viewport.current;
    if(!el)return;
    if(arc){el.scrollTop=0;el.scrollLeft=0;return;}
    el.scrollLeft=el.scrollWidth*center.current.x-el.clientWidth/2;
    el.scrollTop=el.scrollHeight*center.current.y-el.clientHeight/2;
  },[zoom,arc]);
  const svg = useRef<SVGSVGElement>(null);
  useLayoutEffect(() => {
    if (!svg.current) return;
    const box = svg.current.getBBox();
    setPadding(Math.ceil(Math.max(0,-box.x,box.x + box.width - SIZE)) + 10);
  },[doc,siteLabels,featureLabels,tracks.mapAnnotations,tracks.mapLabels,arc]);

  const drag = useMapDrag(n, onSelect, (x, y, initial) => {
    if (!circular) {
      if (initial && Math.abs(y - CY) > 12) return null;
      return (x - CX + BACKBONE) / (2 * BACKBONE);
    }
    const radius = Math.hypot(x - CX, y - CY);
    if (initial && Math.abs(radius - BACKBONE) > 24) return null;
    return ((Math.atan2(x - CX, CY - y)-rotation) / (2 * Math.PI) + 2) % 1;
  });

  if (n === 0) {
    return <EmptyMap name={doc.name} />;
  }

  return (
    <div data-map-output className="relative h-full min-h-0 min-w-0">
      <div className="absolute top-1 left-2 z-10">{controls}</div>
      <div ref={viewport} className="h-full overflow-auto" onScroll={e=>{
        const el=e.currentTarget;
        center.current={x:(el.scrollLeft+el.clientWidth/2)/el.scrollWidth,y:(el.scrollTop+el.clientHeight/2)/el.scrollHeight};
      }}>
    {arc ? <ArcMap doc={doc} tracks={tracks} sites={visibleSites} rings={rings}
      selection={selection} rotation={rotation} zoom={zoom} onSelect={onSelect}/> :
    <svg {...drag}
      style={{width:zoom*100+'%',height:zoom*100+'%',maxWidth:'none'}}
      ref={svg} viewBox={`${-padding} 0 ${SIZE + 2*padding} ${SIZE}`}
      className="h-full w-full touch-none select-none"
      role="img"
      aria-label={`${circular ? 'Circular' : 'Linear'} map of ${doc.name}`}
      onClick={() => onSelect(null)}
    >
      {/* backbone */}
      {circular ? (
        <circle cx={CX} cy={CY} r={BACKBONE} fill="none" stroke="currentColor" strokeWidth={3} opacity={0.35} />
      ) : (
        <line x1={CX - BACKBONE} y1={CY} x2={CX + BACKBONE} y2={CY} stroke="currentColor" strokeWidth={3} opacity={0.35} />
      )}

      <g transform={`rotate(${rotation*180/Math.PI} ${CX} ${CY})`}>
      {circular && (
        <line x1={CX} y1={CY - BACKBONE - 8} x2={CX} y2={CY - BACKBONE + 8} stroke="currentColor" strokeWidth={2} opacity={0.5} />
      )}



      {tracks.mapAnnotations && doc.features.map((f) => {
        const ring = rings.get(f.id) ?? 0;
        const rOuter = BACKBONE + TRACK / 2 + ring * (TRACK + 3);
        const rInner = rOuter - TRACK;
        const a0 = angleFor(f.start, n);
        const a1 = angleFor(f.end, n);
        return (
          <path
            key={f.id}
            d={arcArrowPath(CX, CY, rInner, rOuter, a0, a1, f.strand)}
            fill={featureColor(f)}
            opacity={0.9}
            className="cursor-pointer"
            onClick={(e) => {
              e.stopPropagation();
              onSelect({ start: f.start, end: f.end, strand: f.strand }, e.shiftKey);
            }}
          >
            <title>{`${f.name} (${f.type}) ${f.start + 1}–${f.end}`}</title>
          </path>
        );
      })}

      {selection && circular && <SelectionArc selection={selection} length={n}
        outer={BACKBONE+18+(tracks.mapAnnotations ? Math.max(0,...rings.values())*(TRACK+3) : 0)}/>}
      </g>
      {tracks.axis && circular && <g className="pointer-events-none" opacity={.72} data-map-ruler>
        {mapTicks(n).filter(pos=>pos===1||n-pos>n*.055).map(pos=>{
          const angle=angleFor(pos-.5,n)+rotation;
          const a=polar(CX,CY,BACKBONE-15,angle);
          const b=polar(CX,CY,BACKBONE-22,angle);
          const label=polar(CX,CY,BACKBONE-44,angle);
          return <g key={pos}>
            <line x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke="currentColor"/>
            <text x={label.x} y={label.y} fontSize={11} fill="currentColor" textAnchor="middle" dominantBaseline="middle">{formatBases(pos)}</text>
          </g>;
        })}
      </g>}
      {tracks.mapAnnotations && tracks.mapLabels && featureLabels.map(({ item, angle, y, side }) => {
        const anchor = polar(CX, CY, BACKBONE + 26, angle);
        const x = side === 'right' ? CX + BACKBONE + 56 : CX - BACKBONE - 56;
        return (
          <g key={`label-${item.id}`} className="cursor-pointer hover:underline"
            onClick={e => {
              e.stopPropagation();
              onSelect({ start: item.start, end: item.end, strand: item.strand }, e.shiftKey);
            }}>
            <polyline
              points={`${anchor.x},${anchor.y} ${x + (side === 'right' ? -10 : 10)},${y}`}
              fill="none"
              stroke={featureColor(item)}
              strokeWidth={1}
              opacity={0.5}
            />
            <text
              x={x}
              y={y}
              dominantBaseline="middle"
              textAnchor={side === 'right' ? 'start' : 'end'}
              fontSize={11}
              fill="currentColor"
            >
              {item.name}
            </text>
          </g>
        );
      })}

      {siteLabels.map(({ item, angle, y, side }) => {
        const tickFrom = polar(CX, CY, BACKBONE - 10, angle);
        const tickTo = polar(CX, CY, BACKBONE + 4, angle);
        const x = side === 'right' ? CX + BACKBONE + 128 : CX - BACKBONE - 128;
        return (
          <g key={`site-${item.enzyme.name}-${item.topCut}`}>
            <line x1={tickFrom.x} y1={tickFrom.y} x2={tickTo.x} y2={tickTo.y} stroke="currentColor" strokeWidth={1} opacity={0.6} />
            <polyline
              points={`${polar(CX, CY, BACKBONE + 6, angle).x},${polar(CX, CY, BACKBONE + 6, angle).y} ${x + (side === 'right' ? -6 : 6)},${y}`}
              fill="none"
              stroke="currentColor"
              strokeWidth={0.75}
              opacity={0.22}
            />
            <text
              x={x}
              y={y}
              dominantBaseline="middle"
              textAnchor={side === 'right' ? 'start' : 'end'}
              fontSize={10}
              fill="currentColor"
              opacity={0.8}
              className="cursor-pointer"
              onClick={(e) => {
                e.stopPropagation();
                onSelect({ start: item.siteStart, end: Math.min(n, item.siteStart + item.enzyme.size), strand: item.strand }, e.shiftKey);
              }}
            >
              {`${item.enzyme.name} (${formatBases(item.topCut + 1)})`}
            </text>
          </g>
        );
      })}

      <text x={CX} y={CY - 8} textAnchor="middle" fontSize={17} fontWeight={600} fill="currentColor">
        {doc.name}
      </text>
      <text x={CX} y={CY + 14} textAnchor="middle" fontSize={12} fill="currentColor" opacity={0.65}>
        {`${formatBases(n)} bp`}
      </text>
      <text x={CX} y={CY + 32} textAnchor="middle" fontSize={10} fill="currentColor" opacity={0.45}>
        {circular ? 'circular' : 'linear'}
      </text>
    </svg>}
      </div>
    </div>
  );
}

function SelectionArc({selection,length,outer}:{selection:Selection;length:number;outer:number}){
  const inner=BACKBONE-75;
  const first=angleFor(selection.start,length);
  const last=angleFor(selection.end,length);
  const large=(last-first+2*Math.PI)%(2*Math.PI)>Math.PI?1:0;
  const point=(r:number,a:number)=>{
    const p=polar(CX,CY,r,a);
    return p.x+','+p.y;
  };
  const full=selection.end-selection.start>=length;
  return <g data-radial-selection className="pointer-events-none">
    {full?<circle cx={CX} cy={CY} r={(inner+outer)/2} stroke="#54c6aa" strokeOpacity=".41"
      strokeWidth={outer-inner} fill="none"/>:<>
      <path fill="#54c6aa" fillOpacity=".46"
        d={`M${point(outer,first)} A${outer} ${outer} 0 ${large} 1 ${point(outer,last)}
           L${point(inner,last)} A${inner} ${inner} 0 ${large} 0 ${point(inner,first)} Z`}/>
      {[first,last].map((a,i)=><g key={i} transform={`translate(${CX} ${CY}) rotate(${a*180/Math.PI})`}>
        <line x1={inner} x2={outer} stroke="currentColor" strokeWidth={1.5}/>
        <circle cx={outer} cy={0} r={3.5} fill="var(--accent)" stroke="var(--paper)"/>
      </g>)}
    </>}
  </g>;
}

function EmptyMap({ name }: { name: string }) {
  return (
    <div className="flex h-full items-center justify-center text-sm opacity-60">
      {name} has no sequence yet.
    </div>
  );
}

/**
 * Put overlapping features on separate rings so none is hidden behind another.
 * Features are swept in positional order, which is what makes the first free
 * ring the right one; sorting by size instead would scatter them.
 */
function assignRings(features: Feature[], length: number): Map<string, number> {
  const ringEnds: number[] = [];
  const out = new Map<string, number>();
  const ordered = [...features].sort((a, b) => a.start - b.start || b.end - a.end);
  for (const f of ordered) {
    const end = Math.min(f.end, f.start + length);
    let ring = ringEnds.findIndex((e) => e <= f.start);
    if (ring === -1) {
      ring = ringEnds.length;
      ringEnds.push(end);
    } else {
      ringEnds[ring] = end;
    }
    out.set(f.id, ring);
  }
  return out;
}
