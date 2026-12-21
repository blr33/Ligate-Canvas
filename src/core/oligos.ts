/**
 * The primer repository: a list of oligos kept outside any one sequence, and
 * the reader that fills it from a pasted table. A spreadsheet pasted from
 * Excel or Google Sheets arrives as tab-separated text, and a file saved from
 * one arrives as comma-separated text, so both are read here.
 */
import { newId, normalizeSeq } from './sequence';
import type { Primer } from './types';

export interface OligoRow {
  name: string;
  sequence: string;
  notes?: string;
  fields?:Record<string,string>;
}

export interface OligoTable {
  rows: OligoRow[];
  /** Lines that could not be read, and why. */
  problems: string[];
  /** Which columns were taken as the name and the sequence. */
  columns: { name: string; sequence: string; notes?: string } | null;
}

const NAME_HEADERS = ['name', 'oligo', 'oligo name', 'primer', 'primer name', 'id', 'label'];
const SEQUENCE_HEADERS = ['sequence', 'seq', 'bases', 'oligo sequence', 'primer sequence', '5\'-3\'', '5->3'];
const NOTE_HEADERS = ['notes', 'note', 'description', 'comment', 'comments', 'purpose'];

/** Split one line of a table. A tab wins over a comma, since Excel pastes tabs. */
export function splitLine(line: string, separator: string): string[] {
  if (separator === '\t') return line.split('\t').map(unquote);
  const out: string[] = [];
  let field = '';
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i] as string;
    if (quoted) {
      if (ch === '"' && line[i + 1] === '"') { field += '"'; i++; }
      else if (ch === '"') quoted = false;
      else field += ch;
    } else if (ch === '"') {
      quoted = true;
    } else if (ch === ',') {
      out.push(field.trim());
      field = '';
    } else {
      field += ch;
    }
  }
  out.push(field.trim());
  return out;
}

function unquote(field: string): string {
  const trimmed = field.trim();
  return trimmed.startsWith('"') && trimmed.endsWith('"') ? trimmed.slice(1, -1).replace(/""/g, '"') : trimmed;
}

/** True when a field is nothing but bases, so it can only be a sequence. */
function looksLikeDna(field: string): boolean {
  const cleaned = field.replace(/\s/g, '');
  return cleaned.length >= 8 && /^[ACGTUacgtuRYSWKMBDHVNryswkmbdhvn]+$/.test(cleaned);
}

/**
 * Read a pasted or uploaded table of oligos. A header row is used when there
 * is one; without a header the column that holds bases is taken as the
 * sequence and the first other column as the name.
 */
export function parseOligoTable(text: string, capture?: (row: {number:number; sequence:string; raw:string; extra:[string,string][]})=>void, mapping?:{name:number;sequence:number}): OligoTable {
  const lines = text.split(/\r?\n/).map(l=>l.replace(/^\uFEFF/, '')).filter(l=>l.trim()!=='');
  if (lines.length === 0) return { rows: [], problems: ['There was nothing to read.'], columns: null };

  const separator = (lines[0] as string).includes('\t') ? '\t' : ',';
  const first = splitLine(lines[0] as string, separator);
  const lowered = first.map((h) => h.toLowerCase());

  let nameAt = lowered.findIndex((h) => NAME_HEADERS.includes(h));
  let sequenceAt = lowered.findIndex((h) => SEQUENCE_HEADERS.includes(h) || /^sequence\s*\(\s*5['′’]?\s*(?:->|→|-)\s*3['′’]?\s*\)$/.test(h));
  let notesAt = lowered.findIndex((h) => NOTE_HEADERS.includes(h));
  if(mapping){
    if(mapping.name===mapping.sequence||first[mapping.name]===undefined||first[mapping.sequence]===undefined)
      return {rows:[],problems:['Choose separate name and sequence columns.'],columns:null};
    nameAt=mapping.name;
    sequenceAt=mapping.sequence;
    if(notesAt===nameAt||notesAt===sequenceAt)notesAt=-1;
  }
  let body = lines.slice(1);
  let columns: OligoTable['columns'] = nameAt >= 0 && sequenceAt >= 0
    ? { name: first[nameAt] as string, sequence: first[sequenceAt] as string, ...(notesAt >= 0 ? { notes: first[notesAt] as string } : {}) }
    : null;

  const header=columns!==null;
  if (columns === null) {
    // No usable header: work the columns out from the first line of data.
    body = lines;
    notesAt = -1;
    // Two pasted spreadsheet columns use the displayed Name, Sequence order.
    sequenceAt = separator==='\t' && first.length===2 ? 1 : first.findIndex(looksLikeDna);
    if (sequenceAt === -1) {
      return { rows: [], problems: ['No column of bases was found.'], columns: null };
    }
    nameAt = first.findIndex((f, i) => i !== sequenceAt && f !== '');
    columns = { name: nameAt >= 0 ? `column ${nameAt + 1}` : 'none', sequence: `column ${sequenceAt + 1}` };
  }

  const rows: OligoRow[] = [];
  const problems: string[] = [];
  const seen = new Set<string>();

  body.forEach((line, i) => {
    const fields = splitLine(line, separator);
    const rawSequence = fields[sequenceAt] ?? '';
    const sequence = normalizeSeq(rawSequence).replace(/U/g, 'T');
    if (sequence === '') {
      problems.push(`Line ${i + 1} has no sequence.`);
      return;
    }
    if (!/^[ACGTRYSWKMBDHVN]+$/.test(sequence)) {
      problems.push(`Line ${i + 1} has letters that are not bases: ${rawSequence}.`);
      return;
    }
    const given = (nameAt >= 0 ? fields[nameAt] ?? '' : '').trim();
    let name = given === '' ? `Oligo ${rows.length + 1}` : given;
    if (seen.has(name.toLowerCase())) {
      problems.push(`More than one oligo is called ${name}; the later ones were numbered.`);
      let n = 2;
      while (seen.has(`${name} ${n}`.toLowerCase())) n++;
      name = `${name} ${n}`;
    }
    seen.add(name.toLowerCase());
    const notes = notesAt >= 0 ? (fields[notesAt] ?? '').trim() : '';
    capture?.({number:i+(header?2:1), sequence, raw:rawSequence,
      extra:(header?first:fields).flatMap((label,j):[string,string][]=>j===nameAt||j===sequenceAt?[]:
        [[header&&label?label:'Column '+(j+1),fields[j]??'']])});
    const extra=Object.fromEntries((header?first:fields).flatMap((label,j)=>
      j===nameAt||j===sequenceAt||j===notesAt?[]:[[header&&label?label:'Column '+(j+1),fields[j]??'']]));
    rows.push({ name, sequence, ...(notes === '' ? {} : { notes }),...(Object.keys(extra).length?{fields:extra}:{}) });
  });

  return { rows, problems, columns };
}

/** Turn read rows into primers with ids. */
export function oligosToPrimers(rows: OligoRow[]): Primer[] {
  return rows.map((row) => ({
    id: newId('oligo'),
    name: row.name,
    ...(row.fields?{fields:row.fields}:{}),
    sequence: row.sequence,
    ...(row.notes === undefined ? {} : { notes: row.notes }),
  }));
}

/** The repository as a table, for sending back out to a spreadsheet. */
export function oligosToCsv(primers: Primer[]): string {
  const escape = (value: string) => (/[",\n]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value);
  const extra=[...new Set(primers.flatMap(p=>Object.keys(p.fields??{})))];
  const lines = [['Name','Sequence','Notes',...extra].map(escape).join(',')];
  for (const p of primers) lines.push([p.name, p.sequence, p.notes ?? '',...extra.map(k=>p.fields&&Object.hasOwn(p.fields,k)?p.fields[k]??'':'')].map(escape).join(','));
  return `${lines.join('\n')}\n`;
}
