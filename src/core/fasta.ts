import type { DnaSequence } from './types';
import { emptySequence, newId, normalizeSeq } from './sequence';

/** Parse one or more FASTA records. Circularity is not expressed in FASTA, so records come back linear. */
export function parseFasta(text: string): DnaSequence[] {
  const out: DnaSequence[] = [];
  let current: { header: string; chunks: string[] } | null = null;

  const flush = () => {
    if (!current) return;
    const [name = 'Untitled', ...rest] = current.header.split(/\s+/);
    out.push({
      ...emptySequence(name),
      id: newId('seq'),
      seq: normalizeSeq(current.chunks.join('')),
      topology: 'linear',
      description: rest.join(' ') || undefined,
    });
    current = null;
  };

  for (const line of text.split(/\r?\n/)) {
    if (line.startsWith('>')) {
      flush();
      current = { header: line.slice(1).trim(), chunks: [] };
    } else if (current) {
      current.chunks.push(line);
    }
  }
  flush();
  return out;
}

export function toFasta(s: DnaSequence, lineLength = 60): string {
  const header = `>${s.name}${s.description ? ' ' + s.description : ''}`;
  const lines: string[] = [header];
  for (let i = 0; i < s.seq.length; i += lineLength) {
    lines.push(s.seq.slice(i, i + lineLength));
  }
  return lines.join('\n') + '\n';
}
