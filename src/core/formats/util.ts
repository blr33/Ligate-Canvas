/**
 * Small helpers shared by the file readers in this folder.
 *
 * Several readers here follow pStash (github.com/jameshyojaelee/pStash,
 * MIT licence, copyright 2026 pStash Contributors), adapted to Ligate's
 * simpler data model. See NOTICE.md at the top of the repository.
 */
import { sanitizeColor } from '../types';
import type { Feature, Strand } from '../types';
import { newId } from '../sequence';

export function latin1(bytes: Uint8Array, start = 0, end = bytes.length): string {
  let out = '';
  const stop = Math.min(end, bytes.length);
  for (let i = start; i < stop; i += 8192) {
    out += String.fromCharCode(...bytes.subarray(i, Math.min(stop, i + 8192)));
  }
  return out;
}

export function utf8(bytes: Uint8Array): string {
  return new TextDecoder('utf-8', { fatal: false }).decode(bytes);
}

/** Decode text in whichever of UTF-8 or Latin-1 it is written. */
export function textOf(bytes: Uint8Array): string {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return latin1(bytes);
  }
}

export function unescapeXml(s: string): string {
  return s
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, n: string) => safeChar(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n: string) => safeChar(parseInt(n, 16)))
    .replace(/&amp;/g, '&');
}

function safeChar(code: number): string {
  return Number.isFinite(code) && code > 0 && code < 0x110000 ? String.fromCodePoint(code) : '';
}

/** SnapGene wraps notes in HTML; keep the words, drop the markup. */
export function stripHtml(s: string): string {
  return s.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
}

export interface XmlElement {
  attrs: Record<string, string>;
  body: string;
}

function parseAttrs(header: string): Record<string, string> {
  const attrs: Record<string, string> = Object.create(null);
  const re = /([A-Za-z_][\w:.-]*)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(header)) !== null) {
    const key = m[1] as string;
    if (key === '__proto__') continue;
    attrs[key] = unescapeXml(m[2] ?? m[3] ?? '');
  }
  return attrs;
}

/** End of a tag, skipping any `>` inside quoted attribute values. */
function tagEnd(xml: string, from: number): number {
  let quote: string | null = null;
  for (let i = from; i < xml.length; i++) {
    const ch = xml[i];
    if (quote) { if (ch === quote) quote = null; }
    else if (ch === '"' || ch === "'") quote = ch;
    else if (ch === '>') return i;
  }
  return -1;
}

/**
 * The `<tag>` elements that sit directly inside `xml` (not nested inside
 * another element of the same name), with their attributes and inner text.
 * A small reader for the tidy XML that SnapGene writes, not a general parser.
 */
export function elements(xml: string, tag: string): XmlElement[] {
  const out: XmlElement[] = [];
  const open = new RegExp(`<${tag}(?=[\\s/>])`, 'g');
  const close = `</${tag}>`;
  let m: RegExpExecArray | null;
  while ((m = open.exec(xml)) !== null) {
    const headerEnd = tagEnd(xml, m.index);
    if (headerEnd < 0) break;
    const header = xml.slice(m.index + tag.length + 1, headerEnd);
    const attrs = parseAttrs(header);
    if (header.trimEnd().endsWith('/')) {
      out.push({ attrs, body: '' });
      open.lastIndex = headerEnd + 1;
      continue;
    }
    // Find the matching close tag, counting nested elements of the same name.
    let depth = 1;
    let pos = headerEnd + 1;
    const inner = new RegExp(`<${tag}(?=[\\s/>])|${close.replace('/', '\\/')}`, 'g');
    inner.lastIndex = pos;
    let bodyEnd = xml.length;
    let n: RegExpExecArray | null;
    while ((n = inner.exec(xml)) !== null) {
      if (n[0] === close) {
        depth--;
        if (depth === 0) { bodyEnd = n.index; pos = n.index + close.length; break; }
      } else {
        const e = tagEnd(xml, n.index);
        if (e < 0) break;
        if (!xml.slice(n.index, e).trimEnd().endsWith('/')) depth++;
        inner.lastIndex = e + 1;
      }
    }
    out.push({ attrs, body: xml.slice(headerEnd + 1, bodyEnd) });
    open.lastIndex = Math.max(pos, headerEnd + 1);
  }
  return out;
}

export function tagText(xml: string, tag: string): string | undefined {
  const m = new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)</${tag}>`).exec(xml);
  return m ? unescapeXml(m[1] as string).trim() : undefined;
}

/**
 * A feature from a 1-based inclusive range. On a circular sequence a range
 * whose start is after its end runs across the origin.
 */
export function featureFrom(
  name: string,
  type: string,
  first: number,
  last: number,
  strand: Strand,
  seqLength: number,
  circular: boolean,
  extra: { color?: string; notes?: Record<string, string> } = {},
): Feature | null {
  if (!Number.isFinite(first) || !Number.isFinite(last) || first < 1 || last < 1) return null;
  if (seqLength > 0 && (first > seqLength || last > seqLength)) return null;
  let start = first - 1;
  let end = last;
  let wraps = false;
  if (first > last) {
    if (!circular) { start = last - 1; end = first; }
    else { end = last + seqLength; wraps = true; }
  }
  return {
    id: newId('feat'),
    name,
    type,
    start,
    end,
    strand,
    ...(wraps ? { wraps } : {}),
    ...(sanitizeColor(extra.color) ? { color: sanitizeColor(extra.color) } : {}),
    ...(extra.notes && Object.keys(extra.notes).length > 0 ? { notes: extra.notes } : {}),
  };
}

/** File name without its folder or extension. */
export function stem(fileName: string): string {
  const base = fileName.split(/[\\/]/).pop() ?? fileName;
  return base.replace(/\.[^.]+$/, '') || base;
}

export function extension(fileName: string): string {
  const m = /\.([^.\\/]+)$/.exec(fileName);
  return m ? (m[1] as string).toLowerCase() : '';
}
