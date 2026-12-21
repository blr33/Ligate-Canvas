/** Shared geometry for the circular map. */

export interface Point { x: number; y: number }

/** Position 0 sits at 12 o'clock; positions increase clockwise. */
export function angleFor(position: number, length: number): number {
  if (length <= 0) return -Math.PI / 2;
  return (position / length) * Math.PI * 2 - Math.PI / 2;
}

export function polar(cx: number, cy: number, r: number, angle: number): Point {
  return { x: cx + r * Math.cos(angle), y: cy + r * Math.sin(angle) };
}

/**
 * An annulus segment with one end drawn as an arrowhead, used for a feature.
 * `strand` decides which end carries the point.
 */
export function arcArrowPath(
  cx: number, cy: number, rInner: number, rOuter: number,
  a0: number, a1: number, strand: 1 | -1,
): string {
  const span = a1 - a0;
  const rMid = (rInner + rOuter) / 2;
  // The arrowhead takes up to a fifth of the arc, and never more than 6 degrees.
  const head = Math.min(Math.abs(span) / 5, (6 * Math.PI) / 180) * Math.sign(span || 1);
  const large = Math.abs(span) > Math.PI ? 1 : 0;

  if (strand === 1) {
    const bodyEnd = a1 - head;
    const p1 = polar(cx, cy, rOuter, a0);
    const p2 = polar(cx, cy, rOuter, bodyEnd);
    const tip = polar(cx, cy, rMid, a1);
    const p3 = polar(cx, cy, rInner, bodyEnd);
    const p4 = polar(cx, cy, rInner, a0);
    return [
      `M${p1.x} ${p1.y}`,
      `A${rOuter} ${rOuter} 0 ${large} 1 ${p2.x} ${p2.y}`,
      `L${tip.x} ${tip.y}`,
      `L${p3.x} ${p3.y}`,
      `A${rInner} ${rInner} 0 ${large} 0 ${p4.x} ${p4.y}`,
      'Z',
    ].join(' ');
  }

  const bodyStart = a0 + head;
  const p1 = polar(cx, cy, rOuter, a1);
  const p2 = polar(cx, cy, rOuter, bodyStart);
  const tip = polar(cx, cy, rMid, a0);
  const p3 = polar(cx, cy, rInner, bodyStart);
  const p4 = polar(cx, cy, rInner, a1);
  return [
    `M${p1.x} ${p1.y}`,
    `A${rOuter} ${rOuter} 0 ${large} 0 ${p2.x} ${p2.y}`,
    `L${tip.x} ${tip.y}`,
    `L${p3.x} ${p3.y}`,
    `A${rInner} ${rInner} 0 ${large} 1 ${p4.x} ${p4.y}`,
    'Z',
  ].join(' ');
}

export interface LabelSlot<T> {
  item: T;
  /** The angle the label points at. */
  angle: number;
  /** Where the label text is drawn after de-overlapping. */
  y: number;
  side: 'left' | 'right';
}

/**
 * Place labels in two columns, one each side of the circle, and push them
 * apart vertically so that none overlaps its neighbour.
 */
export function layoutLabels<T>(
  items: Array<{ item: T; angle: number }>,
  cy: number,
  radius: number,
  lineHeight: number,
  bounds: { top: number; bottom: number },
): Array<LabelSlot<T>> {
  const slots: Array<LabelSlot<T>> = items.map(({ item, angle }) => ({
    item,
    angle,
    y: cy + radius * Math.sin(angle),
    side: Math.cos(angle) >= 0 ? 'right' : 'left',
  }));

  for (const side of ['left', 'right'] as const) {
    const column = slots.filter((s) => s.side === side).sort((a, b) => a.y - b.y);
    // Center each cluster around its anchors instead of pushing every
    // collision down. Merge adjacent runs until their rows no longer overlap.
    const runs: {center:number; count:number}[] = [];
    for (const slot of column) {
      let center=slot.y, count=1;
      while (runs.length) {
        const prior=runs[runs.length-1]!;
        if (center-prior.center >= (count+prior.count)*lineHeight/2) break;
        runs.pop();
        center=(prior.center*prior.count+center*count)/(prior.count+count);
        count+=prior.count;
      }
      runs.push({center,count});
    }
    let row=0;
    for (const {center,count} of runs) {
      const top=Math.max(bounds.top+row*lineHeight,Math.min(
        center-(count-1)*lineHeight/2, bounds.bottom-(column.length-row-1)*lineHeight));
      for(let i=0;i<count;i++) column[row++]!.y=top+i*lineHeight;
    }
  }
  return slots;
}

export function formatBases(n: number): string {
  return n.toLocaleString('en-US');
}

/** One-based map positions, spaced to keep long labels apart. */
export function mapTicks(n:number, target=9){
  if(!n)return [];
  const rough=Math.max(1,n/target);
  const unit=10**Math.floor(Math.log10(rough));
  const step=([1,2,5,10].find(x=>x*unit>=rough)??10)*unit;
  const positions=[1];
  for(let i=step;i<=n;i+=step)if(i>1 && i-1>=step*.5)positions.push(i);
  return positions;
}
