// Only residue 1 has start context in an annotated translation. In an
// unannotated frame, methionines are candidates, not confirmed starts.
import { residueColor } from '../core/protein';

export const methionineStyle = { backgroundColor: residueColor('M'), color: '#14213D', fontWeight: 700 };
const stopStyle = { backgroundColor: '#C62828', color: '#fff', fontWeight: 700 };

export function translationMarker(letter: string, index: number | 'frame') {
  if (letter === '*') return { style: stopStyle, description: 'Stop codon' };
  if (letter !== 'M') return;
  return {
    style: methionineStyle,
    description: index === 'frame' ? 'Possible start codon · Methionine'
      : index === 1 ? 'Start codon · Methionine' : 'Methionine',
  };
}
