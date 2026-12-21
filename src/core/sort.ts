/**
 * Ordering names the way a person reads them, so that oBLR9 comes before
 * oBLR10 and oBLR215 falls between oBLR214 and oBLR216 however they were
 * added. Digits are compared as numbers, everything else letter by letter
 * with case and accents ignored.
 */

const CHUNKS = /(\d+|\D+)/g;

export function naturalCompare(a: string, b: string): number {
  const left = a.match(CHUNKS) ?? [];
  const right = b.match(CHUNKS) ?? [];
  const shared = Math.min(left.length, right.length);

  for (let i = 0; i < shared; i++) {
    const x = left[i] as string;
    const y = right[i] as string;
    const xNumber = /^\d/.test(x);
    const yNumber = /^\d/.test(y);
    if (xNumber && yNumber) {
      const difference = Number(x) - Number(y);
      if (difference !== 0) return difference;
      // 007 and 7 are the same number; the longer run sorts first, as a tie-break.
      if (x.length !== y.length) return x.length - y.length;
    } else {
      const difference = x.localeCompare(y, undefined, { sensitivity: 'base' });
      if (difference !== 0) return difference;
    }
  }

  if (left.length !== right.length) return left.length - right.length;
  return a.localeCompare(b);
}

/** Sort a copy of a list by a name read naturally. */
export function sortByName<T>(items: T[], nameOf: (item: T) => string): T[] {
  return [...items].sort((a, b) => naturalCompare(nameOf(a), nameOf(b)));
}
