/**
 * Reads the files inside a .zip archive, like the ones created
 * when you export several sequences at once. Only stored and deflated
 * entries are read (the two methods every zip tool uses); the deflated ones
 * are unpacked with the browser's own DecompressionStream.
 */

export interface ZipEntry {
  name: string;
  bytes: Uint8Array;
}

export function isZip(bytes: Uint8Array): boolean {
  return bytes.length >= 4 && bytes[0] === 0x50 && bytes[1] === 0x4b && bytes[2] === 0x03 && bytes[3] === 0x04;
}

/** Limits that stop a small, hostile archive from unpacking into gigabytes. */
const MAX_ENTRIES = 1000;
const MAX_TOTAL_BYTES = 200_000_000;

export async function readZip(bytes: Uint8Array): Promise<{ entries: ZipEntry[]; problems: string[] }> {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const problems: string[] = [];

  // The end-of-central-directory record is in the last 64 KB + 22 bytes.
  let eocd = -1;
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 65_557); i--) {
    if (view.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error('This zip archive is damaged: its table of contents is missing.');

  const count = view.getUint16(eocd + 10, true);
  if(count>MAX_ENTRIES)problems.push('Only the first '+MAX_ENTRIES+' ZIP entries were read. Split the archive into smaller batches.');
  let pos = view.getUint32(eocd + 16, true);
  const entries: ZipEntry[] = [];
  let total = 0;

  for (let i = 0; i < count && i < MAX_ENTRIES; i++) {
    if (pos + 46 > bytes.length || view.getUint32(pos, true) !== 0x02014b50) {
      problems.push('Part of the zip archive is damaged; the rest was read.');
      break;
    }
    const flags = view.getUint16(pos + 8, true);
    const method = view.getUint16(pos + 10, true);
    const compressedSize = view.getUint32(pos + 20, true);
    const size = view.getUint32(pos + 24, true);
    const nameLength = view.getUint16(pos + 28, true);
    const extraLength = view.getUint16(pos + 30, true);
    const commentLength = view.getUint16(pos + 32, true);
    const localOffset = view.getUint32(pos + 42, true);
    const name = new TextDecoder().decode(bytes.subarray(pos + 46, pos + 46 + nameLength));
    pos += 46 + nameLength + extraLength + commentLength;

    if (name.endsWith('/') || name.startsWith('__MACOSX/') || /(^|\/)\._/.test(name)) continue;
    if (flags & 0x1) { problems.push(`${name} is password-protected and was skipped.`); continue; }
    if (localOffset + 30 > bytes.length || view.getUint32(localOffset, true) !== 0x04034b50) {
      problems.push(`${name} is damaged and was skipped.`);
      continue;
    }
    const dataStart = localOffset + 30 + view.getUint16(localOffset + 26, true) + view.getUint16(localOffset + 28, true);
    const data = bytes.subarray(dataStart, dataStart + compressedSize);
    if (total + size > MAX_TOTAL_BYTES) { problems.push('The zip archive is too large to open in full; the rest was skipped.'); break; }

    try {
      let out: Uint8Array;
      if (method === 0) out = data;
      else if (method === 8) out = await inflate(data, MAX_TOTAL_BYTES - total);
      else { problems.push(`${name} uses a kind of compression Ligate cannot read.`); continue; }
      total += out.length;
      entries.push({ name, bytes: out });
    } catch {
      problems.push(`${name} could not be unpacked.`);
    }
  }
  return { entries, problems };
}

async function inflate(data: Uint8Array, limit: number): Promise<Uint8Array> {
  const stream = new Blob([data as BlobPart]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
  const reader = stream.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > limit) { await reader.cancel(); throw new Error('too large'); }
    chunks.push(value);
  }
  const out = new Uint8Array(size);
  let at = 0;
  for (const c of chunks) { out.set(c, at); at += c.length; }
  return out;
}
