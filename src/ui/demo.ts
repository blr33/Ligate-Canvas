import {parseGenBank} from '../core/genbank';
import reference from './pUC19.gb?raw';

// Parse a fresh document so edits never affect the bundled reference.
export function demoPlasmid() {
  const doc=parseGenBank(reference)[0]!;
  return {...doc,molecule:'plasmid' as const};
}
