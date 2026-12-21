/**
 * Reads Serial Cloner and DNA Strider files (.xdna).
 *
 * A 112-byte header (byte 2 is 1 for circular; bytes 28-31 hold the
 * sequence length and bytes 96-99 the comment length, both big-endian),
 * then the bases, then the comment, then an optional feature table: one
 * flag byte, two length-prefixed overhang descriptions, a feature count,
 * and for each feature its name, description, type, start and end as
 * length-prefixed text, four flag bytes (the first is the strand, 0 for
 * reverse) and a colour written as "r,g,b,".
 *
 * Adapted from pStash's .xdna reader (MIT licence); see NOTICE.md.
 */
import type { DnaSequence, Feature, Strand } from '../types';
import { emptySequence, newId, normalizeSeq } from '../sequence';
import { importedStep } from './snapgene';
import { featureFrom, latin1, stem, textOf } from './util';

export function parseXdna(bytes: Uint8Array, fileName: string): DnaSequence {
  if (bytes.length < 112 || bytes[0] !== 0) throw new Error(`${fileName} is not a Serial Cloner file.`);
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const circular = bytes[2] === 1;
  const seqLength = view.getUint32(28, false);
  const commentLength = view.getUint32(96, false);
  if (112 + seqLength > bytes.length) throw new Error(`${fileName} is cut short: it ends partway through its sequence.`);

  const seq = normalizeSeq(latin1(bytes, 112, 112 + seqLength));
  let pos = 112 + seqLength;
  let description: string | undefined;
  if (commentLength > 0 && pos + commentLength <= bytes.length) {
    description = textOf(bytes.subarray(pos, pos + commentLength)).trim() || undefined;
    pos += commentLength;
  }

  const readText = (): string => {
    if (pos >= bytes.length) return '';
    const length = bytes[pos++] as number;
    const text = textOf(bytes.subarray(pos, Math.min(bytes.length, pos + length)));
    pos += length;
    return text;
  };

  const features: Feature[] = [];
  if (pos < bytes.length) {
    pos++; // flag byte
    for (let i = 0; i < 2; i++) {
      const overhang = parseInt(readText(), 10);
      if (Number.isFinite(overhang)) pos += Math.abs(overhang);
    }
    const count = pos < bytes.length ? (bytes[pos++] as number) : 0;
    for (let i = 0; i < count && pos < bytes.length; i++) {
      const name = readText();
      const note = readText().replace(/\r\n?/g, '\n').trim();
      const type = readText() || 'misc_feature';
      let first = parseInt(readText(), 10);
      let last = parseInt(readText(), 10);
      if (pos + 4 > bytes.length) break;
      const strand: Strand = bytes[pos] === 0 ? -1 : 1;
      pos += 4;
      const color = rgbToHex(readText());
      if (strand === -1) [first, last] = [last, first];
      const feature = featureFrom(name || `Feature ${i + 1}`, type, first, last, strand, seq.length, circular, {
        color,
        notes: note ? { note } : undefined,
      });
      if (feature) features.push(feature);
    }
  }

  return {
    ...emptySequence(stem(fileName)),
    id: newId('seq'),
    seq,
    topology: circular ? 'circular' : 'linear',
    features,
    history: [importedStep('Serial Cloner')],
    ...(description ? { description } : {}),
  };
}

function rgbToHex(text: string): string | undefined {
  const parts = text.split(',').map((p) => p.trim()).filter((p) => p.length > 0).map(Number);
  if (parts.length < 3 || parts.slice(0, 3).some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return undefined;
  return '#' + parts.slice(0, 3).map((n) => n.toString(16).padStart(2, '0')).join('');
}
