import type {DnaSequence, Primer} from '../core/types';
import {reverseComplement} from '../core/sequence';
import {findBindings, type PrimerBinding} from '../core/primers';

type Site = NonNullable<Primer['site']>;
export type DisplaySite = PrimerBinding | ReturnType<typeof selectedSite>;

// A user-placed annotation is a visual comparison at a fixed coordinate.
// Keep it separate from the predictions consumed by analysis tools.
export function selectedSite(doc:DnaSequence, primer:Primer, site:Site) {
  const {strand,edge}=site;
  const tail=primer.sequence.slice(0,primer.overhang??0);
  const letters=primer.sequence.slice(tail.length);
  const start=strand===1?edge-letters.length:edge;
  const end=start+letters.length;
  const original=doc.seq.slice(start,end);
  const reference=strand===1?original:reverseComplement(original);
  const mismatchPositions:number[]=[];
  const marks=Array.from(primer.sequence,(letter,i)=>{
    if(i<tail.length)return 'tail';
    const offset=i-tail.length;
    if(reference[offset]===letter)return 'paired';
    mismatchPositions.push(strand===1?start+offset:end-1-offset);
    return 'mismatch';
  });
  const available=strand===1?start:doc.seq.length-end;
  const overhang=doc.topology==='linear'?Math.max(0,tail.length-available):0;
  return {primerId:primer.id,start,end,strand,tail,overhang,marks,mismatchPositions,mismatches:mismatchPositions.length};
}

export function displaySites(doc:DnaSequence):DisplaySite[] {
  const automatic=doc.primers.filter(p=>!p.site);
  const sites:DisplaySite[]=findBindings(doc,automatic);
  for(const p of doc.primers){
    if(!p.site)continue;
    const site=selectedSite(doc,p,p.site);
    if(site.start>=0 && site.end<=doc.seq.length && site.end>site.start)sites.push(site);
  }
  return sites;
}
