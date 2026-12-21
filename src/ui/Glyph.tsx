const paths = {
  folder: 'M2 6h7l2 3h11v11H2z',
  book: 'M5 20V4h14v16H5M9 4v16m3-12h4',
  file: 'M5 3h10l4 4v14H5zM9 11h6m-6 4h6',
  dna: 'M4 3c0 14 16 4 16 18M20 3c0 14-16 4-16 18M5 6h14M5 18h14',
  protein: 'M12 2l9 5v10l-9 5-9-5V7zM7 9l5 3 5-3m-5 3v6',
  search: 'M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0m-2 5 6 6',
  plus: 'M12 5v14M5 12h14',
};

export function Glyph({name}:{name:keyof typeof paths}) {
  return <svg aria-hidden width="17" height="17" viewBox="0 0 24 24" fill="none"
    stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
    <path d={paths[name]}/>
  </svg>;
}
