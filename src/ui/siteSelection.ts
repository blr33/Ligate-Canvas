import type {CutSite} from '../core/enzymes';
import type {DnaSequence} from '../core/types';
import type {Selection} from '../state/store';

// Keep the logical end unrolled for length and clipboard operations.
export function siteSelection(doc:DnaSequence,site:CutSite):Selection {
  const end=site.siteStart+site.enzyme.size;
  return {start:site.siteStart,end:doc.topology==='circular'?end:Math.min(doc.seq.length,end),strand:site.strand};
}

export function visibleEnd(end:number,length:number) {
  return end>length && length>0 ? (end-1)%length+1 : end;
}

// A wrapped range can have two visible pieces even on a single display row.
export function selectionPieces(range:Selection|null,length:number) {
  if(!range || !length)return [];
  const {start,end}=range;
  return end<=length ? [{start,end}] : [{start,end:length},{start:0,end:visibleEnd(end,length)}];
}
