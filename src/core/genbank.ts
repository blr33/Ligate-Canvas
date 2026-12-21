import { sanitizeColor } from './types';
import type { DnaSequence, Feature, Strand } from './types';
import { emptySequence, newId, normalizeSeq } from './sequence';

interface Location {
  start: number;
  end: number;
  strand: Strand;
  wraps: boolean;
}

/**
 * Parse a GenBank location string. Handles the forms that appear in plasmid
 * records: a plain range, complement(), join() across the origin, and the
 * `<`/`>` markers for partial features.
 */
export function parseLocation(raw: string, seqLength: number): Location | null {
  let s = raw.trim();
  let strand: Strand = 1;
  if (s.startsWith('complement(')) {
    strand = -1;
    s = s.slice('complement('.length, -1).trim();
  }
  if (s.startsWith('join(')) {
    const parts = s.slice('join('.length, -1).split(',').map((p) => p.trim());
    const ranges = parts.map((p) => plainRange(p)).filter((r): r is [number, number] => r !== null);
    if (ranges.length === 0) return null;
    const first = ranges[0] as [number, number];
    const last = ranges[ranges.length - 1] as [number, number];
    // A join whose last part ends where the first begins runs across the origin.
    if (ranges.length >= 2 && last[1] <= first[0]) {
      const start = first[0];
      const end = last[1] + seqLength;
      return { start, end, strand, wraps: true };
    }
    return { start: first[0], end: last[1], strand, wraps: false };
  }
  const r = plainRange(s);
  if (!r) return null;
  return { start: r[0], end: r[1], strand, wraps: false };
}

/** Returns a half-open, 0-based range from a 1-based inclusive GenBank range. */
function plainRange(s: string): [number, number] | null {
  const m = /^[<>]?(\d+)(?:\.\.[<>]?(\d+))?$/.exec(s.replace(/\s/g, ''));
  if (!m) return null;
  const a = Number(m[1]);
  const b = m[2] === undefined ? a : Number(m[2]);
  return [a - 1, b];
}

export function parseGenBank(text: string): DnaSequence[] {
  return text
    .split(/^\/\/\s*$/m)
    .map((chunk) => chunk.trim())
    .filter((chunk) => chunk.length > 0)
    .map(parseOneGenBank)
    .filter((s): s is DnaSequence => s !== null);
}

function parseOneGenBank(text: string): DnaSequence | null {
  const lines = text.split(/\r?\n/);
  let name = 'Untitled';
  let topology: 'circular' | 'linear' = 'linear';
  let definition: string | undefined;
  const featureLines: string[] = [];
  const seqChunks: string[] = [];
  let section: 'none' | 'features' | 'origin' = 'none';

  for (const line of lines) {
    if (/^LOCUS\s/.test(line)) {
      const parts = line.trim().split(/\s+/);
      name = parts[1] ?? name;
      if (/\bcircular\b/i.test(line)) topology = 'circular';
      section = 'none';
      continue;
    }
    if (/^DEFINITION\s/.test(line)) {
      definition = line.slice('DEFINITION'.length).trim();
      continue;
    }
    if (/^FEATURES\s/.test(line)) { section = 'features'; continue; }
    if (/^ORIGIN/.test(line)) { section = 'origin'; continue; }
    if (/^[A-Z]/.test(line)) { section = 'none'; continue; }

    if (section === 'features') featureLines.push(line);
    else if (section === 'origin') seqChunks.push(line.replace(/[\d\s]/g, ''));
  }

  const seq = normalizeSeq(seqChunks.join(''));
  const features = parseFeatureTable(featureLines, seq.length);

  return restorePrimerRecords({
    ...emptySequence(name),
    id: newId('seq'),
    name,
    seq,
    topology,
    description: definition,
    features,
  });
}

// Some exporters store the full primer as a sequence qualifier in a note.
// Use only the recorded letters and interval. Never infer a primer from a
// feature label or copy a template segment into the library.
export function restorePrimerRecords(doc:DnaSequence):DnaSequence {
  const primers=[...doc.primers];
  const features=doc.features.filter(f=>{
    if(!/^(primer|primer_bind)$/i.test(f.type)||f.wraps||f.start<0||f.end>doc.seq.length||f.end<=f.start)return true;
    const note=f.notes?.note;
    const raw=f.notes?.sequence??(typeof note==='string'?/^\s*sequence\s*:\s*([a-z\s]+)$/i.exec(note)?.[1]:undefined);
    if(typeof raw!=='string')return true;
    const sequence=raw.replace(/\s/g,'').toUpperCase();
    const width=f.end-f.start;
    if(!/^[ACGTRYSWKMBDHVN]+$/.test(sequence)||sequence.length<width)return true;
    const edge=f.strand===1?f.end:f.start;
    if(primers.some(p=>p.id===f.id||p.name===f.name&&p.sequence===sequence&&p.site?.edge===edge&&p.site.strand===f.strand))return true;
    primers.push({id:f.id,name:f.name,sequence,site:{edge,strand:f.strand},
      overhang:sequence.length-width,genbank:{type:f.type,color:f.color,notes:f.notes}});
    return false;
  });
  return features.length===doc.features.length?doc:{...doc,features,primers};
}

export function parseFeatureTable(lines: string[], seqLength: number): Feature[] {
  const features: Feature[] = [];
  let type: string | null = null;
  let locationText = '';
  let qualifiers: string[] = [];

  const flush = () => {
    if (!type) return;
    const loc = parseLocation(locationText, seqLength);
    if (loc) {
      const notes = parseQualifiers(qualifiers);
      features.push({
        id: newId('feat'),
        name: notes['label'] ?? notes['gene'] ?? notes['product'] ?? notes['note'] ?? type,
        type,
        start: loc.start,
        end: loc.end,
        strand: loc.strand,
        wraps: loc.wraps,
        color: sanitizeColor(notes['ApEinfo_fwdcolor'] ?? notes['color']),
        notes,
      });
    }
    type = null;
    locationText = '';
    qualifiers = [];
  };

  for (const line of lines) {
    const head = /^ {5}(\S+)\s+(.*)$/.exec(line);
    if (head) {
      flush();
      type = head[1] as string;
      locationText = head[2] as string;
      continue;
    }
    const cont = /^ {21}(.*)$/.exec(line);
    if (!cont || type === null) continue;
    const body = cont[1] as string;
    if (body.startsWith('/')) qualifiers.push(body);
    else if (qualifiers.length > 0) qualifiers[qualifiers.length - 1] += body;
    else locationText += body.trim();
  }
  flush();
  return features;
}

function parseQualifiers(raw: string[]): Record<string, string> {
  // A null prototype, because the keys come from the file: without it a
  // qualifier called __proto__ or constructor would reach Object.prototype,
  // and a lookup such as notes['constructor'] would find something that was
  // never in the file.
  const out: Record<string, string> = Object.create(null);
  for (const q of raw) {
    const m = /^\/([^=]+)=?(.*)$/.exec(q);
    if (!m) continue;
    const key = m[1] as string;
    if (key === '__proto__') continue;
    let value = (m[2] as string).trim();
    if (value.startsWith('"')) value = value.slice(1);
    if (value.endsWith('"')) value = value.slice(0, -1);
    out[key] = value;
  }
  return out;
}

export function toGenBank(s: DnaSequence,colors=true): string {
  const n = s.seq.length;
  const today = new Date().toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' })
    .replace(/ /g, '-').toUpperCase();
  const lines: string[] = [];
  lines.push(
    `LOCUS       ${s.name.padEnd(16)}${String(n).padStart(7)} bp ${s.molecule==='rna'?'ss-RNA':'ds-DNA'}     ${s.topology.padEnd(8)} SYN ${today}`,
  );
  lines.push(`DEFINITION  ${s.description ?? s.name}`);
  lines.push('FEATURES             Location/Qualifiers');
  for (const f of s.features) {
    lines.push(`     ${f.type.padEnd(16)}${formatLocation(f, n)}`);
    lines.push(`                     /label="${f.name}"`);
    if (colors && f.color) lines.push(`                     /ApEinfo_fwdcolor="${f.color}"`);
  }
  // Keep imported primers in a GenBank round trip, including their original
  // metadata. A detached primer is no longer part of this document.
  for(const p of s.primers){
    if(!p.genbank||!p.site)continue;
    const {edge,strand}=p.site;
    const width=p.sequence.length-(p.overhang??0);
    const start=strand===1?edge-width:edge;
    const end=start+width;
    if(start<0||end>n||width<=0)continue;
    const feature:Feature={...p.genbank,id:p.id,name:p.name,start,end,strand};
    lines.push('     '+feature.type.padEnd(16)+formatLocation(feature,n));
    lines.push('                     /label="'+p.name.replace(/"/g,'""')+'"');
    lines.push('                     /note="sequence: '+p.sequence+'"');
    if(colors&&feature.color)lines.push('                     /ApEinfo_fwdcolor="'+feature.color+'"');
  }
  lines.push('ORIGIN');
  for (let i = 0; i < n; i += 60) {
    const block = s.seq.slice(i, i + 60).toLowerCase();
    const groups = block.match(/.{1,10}/g) ?? [];
    lines.push(`${String(i + 1).padStart(9)} ${groups.join(' ')}`);
  }
  lines.push('//');
  return lines.join('\n') + '\n';
}

function formatLocation(f: Feature, n: number): string {
  let loc: string;
  if (f.wraps && f.end > n) {
    loc = `join(${f.start + 1}..${n},1..${f.end - n})`;
  } else {
    loc = `${f.start + 1}..${f.end}`;
  }
  return f.strand === -1 ? `complement(${loc})` : loc;
}
