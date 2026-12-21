export const labels = {
  annotations: 'Annotations', primers: 'Primers', complement: 'Complement',
  axis: 'Base numbers', translations: 'Translations', indices: 'Amino acid positions',
  mapAnnotations: 'Map annotations', mapPrimers: 'Map primers', mapLabels: 'Feature labels',
};
export type Track = keyof typeof labels;
export type Tracks = Record<Track, boolean> & { hiddenTranslations?: ReadonlySet<string> };
export const defaultTracks: Tracks = {
  annotations: true, primers: true, complement: true, axis: true,
  translations: true, indices: true, mapAnnotations: true, mapPrimers: true, mapLabels: true,
};
