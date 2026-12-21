import type {DnaSequence,Feature} from '../core/types';

// Imported primer features describe positions, not independent oligo records.
// Keep them in the document. A name alone never determines the feature type.
export const collapseAt=5;
export function isPrimerAnnotation(f:Feature){
  return /^(primer|primer_bind)$/i.test(f.type);
}

export function annotationDisplay(doc:DnaSequence|null,overrides:Set<string>){
  const primers=(doc?.features??[]).filter(isPrimerAnnotation);
  const keys=primers.map(f=>doc!.id+'/'+f.id);
  const hidden=new Set(overrides);
  // On crowded records, start collapsed. The store records deviations from
  // that default so individual overrides and group changes share undo history.
  if(keys.length>=collapseAt)for(const key of keys)if(!hidden.delete(key))hidden.add(key);
  return {hidden,keys,count:keys.filter(key=>hidden.has(key)).length};
}

// Use the higher-contrast foreground for imported hex colors.
export function labelInk(color:string){
  const hex=color.slice(1);
  const full=hex.length<=4?[...hex].map(x=>x+x).join(''):hex;
  function channel(offset:number){
    const v=parseInt(full.slice(offset,offset+2),16)/255;
    return v<=.04045?v/12.92:((v+.055)/1.055)**2.4;
  }
  return .2126*channel(0)+.7152*channel(2)+.0722*channel(4)>.179?'#101614':'#ffffff';
}
