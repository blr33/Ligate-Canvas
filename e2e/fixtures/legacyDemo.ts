import { newId } from '../../src/core/sequence';
import type { DnaSequence } from '../../src/core/types';

/**
 * Legacy workspace fixture for tests that rely on the original coordinates.
 * The parts are generic and written here, not copied from any product.
 */
export function demoPlasmid(): DnaSequence {
  const parts: Array<{ name: string; type: string; seq: string; strand: 1 | -1 }> = [
    { name: 'AmpR promoter', type: 'promoter', seq: repeat('CGCGGAACCCCTATTTGTTTATTTTTCTAAATACATTCAAATATGTATCCGCTCATGAGA', 1), strand: 1 },
    { name: 'AmpR', type: 'CDS', seq: repeat('ATGAGTATTCAACATTTCCGTGTCGCCCTTATTCCCTTTTTTGCGGCATTTTGCCTTCCT', 7), strand: 1 },
    { name: 'ori', type: 'rep_origin', seq: repeat('TTGAGATCCTTTTTTTCTGCGCGTAATCTGCTGCTTGCAAACAAAAAAACCACCGCTACC', 5), strand: -1 },
    { name: 'lac promoter', type: 'promoter', seq: 'TTTACACTTTATGCTTCCGGCTCGTATGTTGTGTGGAATTGTGAGCGGATAACAATTTCACACAGGA', strand: 1 },
    { name: 'MCS', type: 'misc_feature', seq: 'GAATTCGAGCTCGGTACCCGGGGATCCTCTAGAGTCGACCTGCAGGCATGCAAGCTT', strand: 1 },
    { name: 'lacZ-alpha', type: 'CDS', seq: repeat('ATGACCATGATTACGCCAAGCTTGCATGCCTGCAGGTCGACTCTAGAGGATCCCCGGG', 3), strand: 1 },
  ];

  let seq = '';
  const features = parts.map((part) => {
    const start = seq.length;
    seq += part.seq;
    return {
      id: newId('feat'),
      name: part.name,
      type: part.type,
      start,
      end: seq.length,
      strand: part.strand,
    };
  });

  return {
    id: newId('seq'),
    name: 'pDemo',
    seq,
    topology: 'circular',
    features,
    primers: [
      { id: newId('primer'), name: 'M13 forward', sequence: 'GTAAAACGACGGCCAGT' },
      { id: newId('primer'), name: 'MCS forward', sequence: 'GAATTCGAGCTCGGTACCCGG' },
    ],
    history: [
      {
        id: newId('step'),
        kind: 'created',
        description: 'Example plasmid generated so the views have something to show.',
        at: new Date().toISOString(),
      },
    ],
    description: 'A synthetic example plasmid.',
  };
}

function repeat(block: string, times: number): string {
  return block.repeat(times);
}
