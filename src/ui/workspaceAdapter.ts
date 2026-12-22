import {workspace} from './Workspace';
export {restorePrimerRecords as restoreDocument} from '../core/genbank';

export function useStars(){
  const stars=workspace(s=>s.library.favorites);
  return {stars,update:(favorites:string[])=>workspace.setState(s=>({library:{...s.library,favorites}}))};
}
