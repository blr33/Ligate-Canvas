/**
 * Reads SnapGene files (.dna, .rna, .prot).
 *
 * A SnapGene file is a run of packets, each a one-byte type, a four-byte
 * big-endian length and that many bytes. The first packet is a fixed
 * "cookie" that says the file is SnapGene's. The packets read here are
 * 0x00 (bases, after one byte of flags; bit 0 means circular), 0x15
 * (protein residues), 0x20 (RNA), 0x0A (features, as XML), 0x05 (primers,
 * as XML) and 0x06 (notes, as XML). Everything else, such as the cloning
 * history and the drawing settings, is skipped.
 *
 * Adapted from pStash's SnapGene codec (MIT licence); see NOTICE.md.
 */
import type { DnaSequence, Feature, Primer, ProteinSequence, Strand } from '../types';
import { emptySequence, newId, normalizeSeq } from '../sequence';
import { elements, featureFrom, latin1, stem, stripHtml, tagText, utf8 } from './util';

export function isSnapGene(bytes: Uint8Array): boolean {
  return bytes.length >= 19 && bytes[0] === 0x09 && latin1(bytes, 5, 13) === 'SnapGene';
}

export type SnapGeneResult =
  | { kind: 'dna'; record: DnaSequence }
  | { kind: 'protein'; record: ProteinSequence };

export function parseSnapGene(bytes: Uint8Array, fileName: string): SnapGeneResult {
  if (!isSnapGene(bytes)) throw new Error(`${fileName} is not a SnapGene file.`);
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const cookieLength = view.getUint32(1, false);

  let seq = '';
  let circular = false;
  let protein = false;
  let featuresXml = '';
  let primersXml = '';
  let notesXml = '';
  let sawSequence = false;

  let pos = 5 + cookieLength;
  while (pos + 5 <= bytes.length) {
    const type = bytes[pos] as number;
    const length = view.getUint32(pos + 1, false);
    pos += 5;
    if (length > bytes.length - pos) throw new Error(`${fileName} is cut short: it ends partway through its contents.`);
    const payload = bytes.subarray(pos, pos + length);
    pos += length;

    switch (type) {
      case 0x00:
      case 0x20:
        if (payload.length >= 1) {
          circular = ((payload[0] as number) & 0x01) !== 0;
          seq = latin1(payload, 1);
          sawSequence = true;
        }
        break;
      case 0x15:
        if (payload.length >= 1) {
          seq = latin1(payload, 1);
          protein = true;
          sawSequence = true;
        }
        break;
      case 0x0a: featuresXml = utf8(payload); break;
      case 0x05: primersXml = utf8(payload); break;
      case 0x06: notesXml = utf8(payload); break;
      default: break;
    }
  }
  if (!sawSequence) throw new Error(`${fileName} has no sequence in it.`);

  const name = stem(fileName);
  const rawDescription = notesXml ? tagText(notesXml, 'Description') : undefined;
  const description = rawDescription ? stripHtml(rawDescription) || undefined : undefined;

  if (protein) {
    const residues = seq.replace(/[^A-Za-z*]/g, '').toUpperCase();
    return {
      kind: 'protein',
      record: {
        id: newId('prot'),
        kind: 'protein',
        name,
        seq: residues,
        features: readFeatures(featuresXml, residues.length, false),
        history: [importedStep('SnapGene')],
        ...(description ? { description } : {}),
      },
    };
  }

  const bases = normalizeSeq(seq.replace(/U/gi, 'T'));
  return {
    kind: 'dna',
    record: {
      ...emptySequence(name),
      id: newId('seq'),
      seq: bases,
      topology: circular ? 'circular' : 'linear',
      features: readFeatures(featuresXml, bases.length, circular),
      primers: readPrimers(primersXml),
      history: [importedStep('SnapGene')],
      ...(description ? { description } : {}),
    },
  };
}

export function importedStep(format: string) {
  return {
    id: newId('step'),
    kind: 'imported',
    description: `Opened from a ${format} file.`,
    at: new Date().toISOString(),
  };
}

function directionality(value: string | undefined): Strand {
  return value === '2' ? -1 : 1;
}

function readFeatures(xml: string, seqLength: number, circular: boolean): Feature[] {
  if (!xml) return [];
  const out: Feature[] = [];
  elements(xml, 'Feature').forEach((el, index) => {
    const name = el.attrs.name || `Feature ${index + 1}`;
    const type = el.attrs.type || 'misc_feature';
    const strand = directionality(el.attrs.directionality);

    // A feature in several pieces (an exon-intron gene, say) is drawn here
    // as one span from its first piece to its last.
    const ranges: Array<[number, number]> = [];
    let color: string | undefined;
    for (const seg of elements(el.body, 'Segment')) {
      const m = /^\s*(\d+)\s*-\s*(\d+)\s*$/.exec(seg.attrs.range ?? '');
      if (!m) continue;
      ranges.push([Number(m[1]), Number(m[2])]);
      if (!color && seg.attrs.type !== 'gap' && seg.attrs.color?.startsWith('#')) color = seg.attrs.color;
    }
    if (ranges.length === 0) return;
    const first = (ranges[0] as [number, number])[0];
    const last = (ranges[ranges.length - 1] as [number, number])[1];

    const notes: Record<string, string> = Object.create(null);
    for (const q of elements(el.body, 'Q')) {
      const key = q.attrs.name;
      if (!key || key.startsWith('_') || key === '__proto__') continue;
      const values = elements(q.body, 'V')
        .map((v) => stripHtml(v.attrs.text ?? v.attrs.predef ?? v.attrs.int ?? ''))
        .filter((v) => v.length > 0);
      if (values.length > 0) notes[key] = values.join('; ');
    }

    const feature = featureFrom(name, type, first, last, strand, seqLength, circular, { color, notes });
    if (feature) out.push(feature);
  });
  return out;
}

function readPrimers(xml: string): Primer[] {
  if (!xml) return [];
  const out: Primer[] = [];
  elements(xml, 'Primer').forEach((el, index) => {
    const sequence = normalizeSeq(el.attrs.sequence ?? '');
    if (!sequence) return;
    const notes = el.attrs.description ? stripHtml(el.attrs.description) : '';
    out.push({
      id: newId('primer'),
      name: el.attrs.name || `Primer ${index + 1}`,
      sequence,
      ...(notes ? { notes } : {}),
      ...(el.attrs.dateAdded ? { addedAt: el.attrs.dateAdded } : {}),
    });
  });
  return out;
}
