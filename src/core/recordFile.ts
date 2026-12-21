import type {Item} from './types';

// Keep record fields at the top level so older readers can still open v1.
const FORMAT='ligate.record';
const VERSION=1;
export function serializeRecord(item:Item):string {
  return JSON.stringify({format:FORMAT,version:VERSION,...item,kind:item.kind??'dna'},null,2)+'\n';
}

export function parseRecord(text:string):Item {
  const raw=JSON.parse(text);
  if(!raw||typeof raw!=='object'||Array.isArray(raw))throw Error('Invalid Ligate record');
  const {format,version,...fields}=raw;
  if((format!==undefined||version!==undefined)&&(format!==FORMAT||version!==VERSION))
    throw Error('Unsupported Ligate record version. Open it with a compatible release.');
  return fields as Item;
}
