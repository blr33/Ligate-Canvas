import {useState} from 'react';
import Modal,{buttonClass,primaryButtonClass} from './Modal';
import {parseOligoTable,oligosToPrimers} from '../core/oligos';
import type {Primer} from '../core/types';

export type Conflict={path:string;raw:string;current:Primer[]};
export function CsvReview({conflict,finish}:{conflict:Conflict;finish:(rows:Primer[]|null)=>void}){
  const {current,raw,path}=conflict;
  const [table]=useState(()=>parseOligoTable(raw));
  const extra=table.rows.filter(r=>!current.some(p=>p.name===r.name&&p.sequence===r.sequence));
  const issues=table.problems;
  return <Modal wide title="Review external CSV changes" onClose={()=>finish(null)} footer={<>
    <button className={buttonClass} onClick={()=>finish(null)}>Cancel</button>
    <button className={buttonClass} onClick={()=>finish([])}>Keep workspace</button>
    <button className={primaryButtonClass} disabled={!!issues.length||!extra.length}
      onClick={()=>finish(oligosToPrimers(extra))}>Add {extra.length} as new records</button>
  </>}>
    <strong>{path}</strong>
    <p className="my-3">The original CSV will be backed up in a separate dated folder before the workspace rewrites it. Existing links and records stay unchanged. Same-name variants are added separately. Formatting and notes-only edits remain in the backup.</p>
    {issues.map((s,i)=><p key={i} role="alert">{s}</p>)}
    <div className="grid grid-cols-2 gap-4">
      {([['Workspace',current],['External file',table.rows]] as const).map(([name,rows])=>
        <section key={name}><b>{name} · {rows.length}</b>
          <ol className="mt-2 max-h-64 overflow-auto">{rows.map((r,i)=>
            <li key={i} className="break-all border-t border-current/10 py-1">
              <strong>{r.name}</strong> {extra.includes(r)?' · New or changed':''}
              <div className="font-mono">{r.sequence}</div>{r.notes}
            </li>)}</ol>
        </section>)}
    </div>
  </Modal>;
}
