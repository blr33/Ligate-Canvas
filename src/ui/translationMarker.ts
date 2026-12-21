// Only residue 1 has start context in an annotated translation. In an
// unannotated frame, methionines are candidates, not confirmed starts.
export const startStyle = { backgroundColor: '#FFE052', color: '#14213D', fontWeight: 700 };
const stopStyle = { backgroundColor: '#C62828', color: '#fff', fontWeight: 700 };

export function translationMarker(letter: string, index: number | 'frame') {
  if (letter === '*') return { style: stopStyle, description: 'Stop codon' };
  if (letter !== 'M' || (index !== 1 && index !== 'frame')) return;
  return {
    style: startStyle,
    description: index === 'frame' ? 'Possible start codon · Methionine' : 'Start codon · Methionine',
  };
}
