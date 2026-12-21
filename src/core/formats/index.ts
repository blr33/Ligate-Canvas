/**
 * Opening a sequence file of any kind Ligate reads: it looks at the bytes
 * first and the file name second, so a file with the wrong extension still
 * opens if its contents are recognisable.
 *
 * Read: SnapGene (.dna, .rna, .prot), GenBank and ApE (.gb, .gbk, .ape,
 * .str), FASTA, EMBL, GFF3 with sequences, Serial Cloner (.xdna), bare
 * sequence text, and zip archives of any of these.
 */
import type { DnaSequence, ProteinSequence } from '../types';
import { parseFasta } from '../fasta';
import { parseGenBank } from '../genbank';
import { isSnapGene, parseSnapGene } from './snapgene';
import { looksLikeEmbl, looksLikeGff3, parseEmbl, parseGff3, parseRawSequence } from './text-formats';
import { parseXdna } from './xdna';
import { isZip, readZip } from './zip';
import { extension, stem, textOf } from './util';

export interface ImportResult {
  dna: DnaSequence[];
  proteins: ProteinSequence[];
  /** Plain sentences about anything that could not be opened. */
  problems: string[];
}

/** The extensions offered in the Open dialog. Contents decide, not these. */
export const OPENABLE_EXTENSIONS = [
  '.dna', '.rna', '.prot', '.gb', '.gbk', '.genbank', '.gbff', '.ape', '.str', '.fa', '.fasta', '.fna', '.fas',
  '.embl', '.gff', '.gff3', '.xdna', '.seq', '.txt', '.zip',
];

/** What to tell someone whose file comes from a program whose format is closed. */
const CLOSED_FORMATS: Record<string, string> = {
  geneious: 'Geneious: select the sequences, choose File, Export, Selected Documents, and pick GenBank.',
  clc: 'CLC Workbench: choose File, Export, and pick GenBank.',
  sbd: 'SeqBuilder: choose File, Export Sequence, and pick GenBank or SnapGene.',
  cx5: 'Clone Manager: choose File, Save As, and pick GenBank.',
  cm5: 'Clone Manager: choose File, Save As, and pick GenBank.',
  gcc: 'Gene Construction Kit: choose File, Export, and pick GenBank.',
  ma4: 'Vector NTI: choose File, Export, and pick GenBank.',
  pa4: 'Vector NTI: choose File, Export, and pick GenBank.',
};

export const MAX_FILE_BYTES = 50_000_000;

export async function importFile(name: string, bytes: Uint8Array, depth = 0): Promise<ImportResult> {
  const result: ImportResult = { dna: [], proteins: [], problems: [] };
  if (bytes.length > MAX_FILE_BYTES) {
    result.problems.push(`${name} is too large to open (over ${MAX_FILE_BYTES / 1e6} MB).`);
    return result;
  }
  const ext = extension(name);
  try {
    if (isZip(bytes)) {
      if (depth > 0) { result.problems.push(`${name} is a zip inside a zip and was skipped.`); return result; }
      const { entries, problems } = await readZip(bytes);
      result.problems.push(...problems);
      for (const entry of entries) {
        const inner = await importFile(entry.name.split('/').pop() ?? entry.name, entry.bytes, depth + 1);
        result.dna.push(...inner.dna);
        result.proteins.push(...inner.proteins);
        // Files in an archive that are not sequences (a README, say) are passed over quietly.
        result.problems.push(...inner.problems.filter((p) => !p.includes('is not a sequence file')));
      }
      if (result.dna.length + result.proteins.length === 0 && result.problems.length === 0) {
        result.problems.push(`${name} has no sequence files in it.`);
      }
      return result;
    }
    if (isSnapGene(bytes)) {
      const read = parseSnapGene(bytes, name);
      if (read.kind === 'dna') result.dna.push(read.record);
      else result.proteins.push(read.record);
      return result;
    }
    if (ext === 'xdna') {
      result.dna.push(parseXdna(bytes, name));
      return result;
    }
    if (CLOSED_FORMATS[ext]) {
      result.problems.push(`${name} is in a closed format Ligate cannot read. Export it as GenBank from ${CLOSED_FORMATS[ext]}`);
      return result;
    }
    if (bytes.subarray(0, 4096).includes(0)) {
      result.problems.push(`${name} is not a sequence file Ligate recognises.`);
      return result;
    }

    const text = textOf(bytes);
    const head = text.trimStart();
    let records: DnaSequence[] = [];
    if (head.startsWith('>')) records = parseFasta(text);
    else if (/^LOCUS\s/.test(head)) records = parseGenBank(text);
    else if (looksLikeEmbl(text)) records = parseEmbl(text);
    else if (looksLikeGff3(text)) {
      const gff = parseGff3(text);
      records = gff.records;
      if (records.length === 0) result.problems.push(`${name} lists features but holds no sequences, so there is nothing to draw them on.`);
      else if (gff.skipped > 0) result.problems.push(`${gff.skipped} feature${gff.skipped === 1 ? '' : 's'} in ${name} did not fit a sequence and ${gff.skipped === 1 ? 'was' : 'were'} left out.`);
    } else {
      const raw = parseRawSequence(text, stem(name));
      if (raw) records = [raw];
      else result.problems.push(`${name} is not a sequence file Ligate recognises.`);
    }
    if (records.length === 1 && records[0]!.name === 'Untitled') records[0] = { ...records[0]!, name: stem(name) };
    result.dna.push(...records);
  } catch (err) {
    result.problems.push(err instanceof Error ? err.message : `${name} could not be read.`);
  }
  return result;
}
