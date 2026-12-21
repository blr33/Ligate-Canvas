import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { importFile } from '../formats';

const fixture = (name: string) =>
  new Uint8Array(readFileSync(fileURLToPath(new URL(`./fixtures/${name}`, import.meta.url))));
const text = (s: string) => new TextEncoder().encode(s);

/** A SnapGene file made from packets, as SnapGene writes them. */
function snapgene(packets: Array<[number, Uint8Array]>, seqType = 1): Uint8Array {
  const cookie = new Uint8Array([...text('SnapGene'), 0, seqType, 0, 15, 0, 19]);
  const all: Array<[number, Uint8Array]> = [[0x09, cookie], ...packets];
  const size = all.reduce((n, [, p]) => n + 5 + p.length, 0);
  const out = new Uint8Array(size);
  const view = new DataView(out.buffer);
  let at = 0;
  for (const [type, payload] of all) {
    out[at] = type;
    view.setUint32(at + 1, payload.length, false);
    out.set(payload, at + 5);
    at += 5 + payload.length;
  }
  return out;
}

async function deflateRaw(data: Uint8Array): Promise<Uint8Array> {
  const stream = new Blob([data as BlobPart]).stream().pipeThrough(new CompressionStream('deflate-raw'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

/** A minimal zip archive with deflated entries. */
async function zip(files: Array<[string, Uint8Array]>): Promise<Uint8Array> {
  const locals: Uint8Array[] = [];
  const centrals: Uint8Array[] = [];
  let offset = 0;
  for (const [name, data] of files) {
    const nameBytes = text(name);
    const packed = await deflateRaw(data);
    const local = new Uint8Array(30 + nameBytes.length + packed.length);
    const lv = new DataView(local.buffer);
    lv.setUint32(0, 0x04034b50, true);
    lv.setUint16(8, 8, true);
    lv.setUint32(18, packed.length, true);
    lv.setUint32(22, data.length, true);
    lv.setUint16(26, nameBytes.length, true);
    local.set(nameBytes, 30);
    local.set(packed, 30 + nameBytes.length);
    const central = new Uint8Array(46 + nameBytes.length);
    const cv = new DataView(central.buffer);
    cv.setUint32(0, 0x02014b50, true);
    cv.setUint16(10, 8, true);
    cv.setUint32(20, packed.length, true);
    cv.setUint32(24, data.length, true);
    cv.setUint16(28, nameBytes.length, true);
    cv.setUint32(42, offset, true);
    central.set(nameBytes, 46);
    locals.push(local);
    centrals.push(central);
    offset += local.length;
  }
  const centralSize = centrals.reduce((n, c) => n + c.length, 0);
  const end = new Uint8Array(22);
  const ev = new DataView(end.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(8, files.length, true);
  ev.setUint16(10, files.length, true);
  ev.setUint32(12, centralSize, true);
  ev.setUint32(16, offset, true);
  const parts = [...locals, ...centrals, end];
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) { out.set(p, at); at += p.length; }
  return out;
}

describe('SnapGene .dna', () => {
  it('reads bases, topology, features, notes and the description', async () => {
    const { dna, problems } = await importFile('sample-d.dna', fixture('sample-d.dna'));
    expect(problems).toEqual([]);
    expect(dna).toHaveLength(1);
    const doc = dna[0]!;
    expect(doc.name).toBe('sample-d');
    expect(doc.topology).toBe('linear');
    expect(doc.seq).toHaveLength(1000);
    expect(doc.seq.startsWith('GCACACTAAGCCTTCCATCT')).toBe(true);
    expect(doc.description).toBe('Sample Sequence D');
    const b = doc.features.find((f) => f.name === 'FeatureB')!;
    expect(b).toMatchObject({ type: 'misc_binding', start: 499, end: 700, strand: 1, color: '#a6acb3' });
    expect(b.notes?.note).toBe('Sample feature B');
    expect(b.notes?.bound_moiety).toBe('Random DNA-Binding Protein 1');
  });

  it('reads a circular file, a reverse feature in pieces, and its primers', async () => {
    const { dna } = await importFile('sample-f.dna', fixture('sample-f.dna'));
    const doc = dna[0]!;
    expect(doc.topology).toBe('circular');
    expect(doc.features.find((f) => f.name === 'FeatureB')).toMatchObject({ start: 399, end: 724, strand: -1 });
    expect(doc.primers).toEqual([
      expect.objectContaining({ name: 'Primer 1', sequence: 'AAATAAAAAACGATTGAAGGTTACA' }),
    ]);
  });

  it('opens a .dna file by its contents even when the name says otherwise', async () => {
    const { dna } = await importFile('renamed.txt', fixture('sample-d.dna'));
    expect(dna[0]?.seq).toHaveLength(1000);
  });

  it('keeps a feature that runs across the origin of a circular plasmid', async () => {
    const features = text('<?xml version="1.0"?><Features><Feature name="ori" type="rep_origin" directionality="1">'
      + '<Segment range="9-2" color="#ffcc00" type="standard"/></Feature></Features>');
    const file = snapgene([[0x00, new Uint8Array([0x03, ...text('ACGTACGTAC')])], [0x0a, features]]);
    const doc = (await importFile('wrap.dna', file)).dna[0]!;
    expect(doc.features[0]).toMatchObject({ start: 8, end: 12, wraps: true });
  });

  it('opens a SnapGene protein as a protein', async () => {
    const file = snapgene([[0x15, new Uint8Array([0x00, ...text('MKVLAAGI*')])]], 2);
    const result = await importFile('enzyme.prot', file);
    expect(result.dna).toEqual([]);
    expect(result.proteins[0]).toMatchObject({ kind: 'protein', name: 'enzyme', seq: 'MKVLAAGI*' });
  });

  it('says plainly when a file is cut short', async () => {
    const whole = fixture('sample-d.dna');
    const { dna, problems } = await importFile('broken.dna', whole.subarray(0, 600));
    expect(dna).toEqual([]);
    expect(problems[0]).toMatch(/cut short/);
  });

  it('ignores markup and hostile colours in feature data', async () => {
    const features = text('<Features><Feature name="x" type="CDS"><Segment range="1-4" color="url(https://evil.example)"/>'
      + '<Q name="__proto__"><V text="bad"/></Q><Q name="note"><V text="&lt;b&gt;bold&lt;/b&gt;"/></Q></Feature></Features>');
    const file = snapgene([[0x00, new Uint8Array([0x00, ...text('ACGTACGT')])], [0x0a, features]]);
    const f = (await importFile('x.dna', file)).dna[0]!.features[0]!;
    expect(f.color).toBeUndefined();
    expect(f.notes?.note).toBe('bold');
    expect(Object.prototype.hasOwnProperty.call(f.notes, '__proto__')).toBe(false);
  });
});

describe('other formats', () => {
  it('reads Serial Cloner .xdna with feature colours and strands', async () => {
    const doc = (await importFile('sample-a.xdna', fixture('sample-a.xdna'))).dna[0]!;
    expect(doc.seq).toHaveLength(1000);
    expect(doc.description).toBe('Sample sequence A');
    expect(doc.features).toEqual([
      expect.objectContaining({ name: 'FeatureA', type: 'promoter', start: 49, end: 150, strand: 1, color: '#bfaf16' }),
      expect.objectContaining({ name: 'FeatureB', type: 'misc_binding', start: 499, end: 700, strand: -1 }),
    ]);
  });

  it('reads EMBL', async () => {
    const doc = (await importFile('AAA03323.embl', fixture('AAA03323.embl'))).dna[0]!;
    expect(doc).toMatchObject({ name: 'AAA03323', topology: 'linear', description: 'Anopheles merus alpha-amylase' });
    expect(doc.seq).toHaveLength(1545);
    expect(doc.features[0]).toMatchObject({ type: 'source', start: 0, end: 1545 });
  });

  it('reads ApE files as GenBank', async () => {
    const ape = 'LOCUS       pApe  12 bp ds-DNA     circular\nFEATURES             Location/Qualifiers\n'
      + '     misc_feature    2..5\n                     /label=site\n                     /ApEinfo_fwdcolor=#00ff00\n'
      + 'ORIGIN\n        1 acgtacgtac gt\n//\n';
    const doc = (await importFile('p.ape', text(ape))).dna[0]!;
    expect(doc).toMatchObject({ name: 'pApe', topology: 'circular', seq: 'ACGTACGTACGT' });
    expect(doc.features[0]).toMatchObject({ name: 'site', color: '#00ff00' });
  });

  it('reads GFF3 with its sequences, and says what it left out', async () => {
    const gff = '##gff-version 3\n'
      + 'pX\t.\tregion\t1\t12\t.\t+\t.\tID=pX;Is_circular=true\n'
      + 'pX\t.\tCDS\t3\t8\t.\t-\t0\tID=c1;Name=lacZ%20alpha\n'
      + 'pX\t.\tgene\t11\t14\t.\t+\t.\tName=across\n'
      + 'other\t.\tgene\t1\t3\t.\t+\t.\tName=nowhere\n'
      + '##FASTA\n>pX\nACGTACGTACGT\n';
    const { dna, problems } = await importFile('p.gff3', text(gff));
    expect(dna[0]).toMatchObject({ name: 'pX', topology: 'circular' });
    expect(dna[0]!.features).toEqual([
      expect.objectContaining({ name: 'lacZ alpha', type: 'CDS', start: 2, end: 8, strand: -1 }),
      expect.objectContaining({ name: 'across', start: 10, end: 14, wraps: true }),
    ]);
    expect(problems).toEqual(['1 feature in p.gff3 did not fit a sequence and was left out.']);
  });

  it('reads bare bases from a text file, named after the file', async () => {
    const doc = (await importFile('insert.txt', text('1 acgtn acgtu\n11 GGCC\n'))).dna[0]!;
    expect(doc).toMatchObject({ name: 'insert', seq: 'ACGTNACGTTGGCC', topology: 'linear' });
  });

  it('refuses prose and unknown binary files instead of making empty sequences', async () => {
    expect(await importFile('notes.txt', text('Dear lab, see attached.'))).toMatchObject({
      dna: [], problems: ['notes.txt is not a sequence file Ligate recognises.'],
    });
    expect((await importFile('photo.jpg', new Uint8Array([0xff, 0xd8, 0, 0, 1]))).problems[0])
      .toMatch(/not a sequence file/);
  });

  it('explains how to export from programs whose formats are closed', async () => {
    const { problems } = await importFile('clone.geneious', text('x'));
    expect(problems[0]).toMatch(/Geneious.*GenBank/);
  });
});

describe('zip archives', () => {
  it('opens every sequence inside, and passes over files that are not sequences', async () => {
    const archive = await zip([
      ['export/a.dna', fixture('sample-d.dna')],
      ['export/b.fasta', text('>b\nACGT\n')],
      ['export/README.txt', text('Project export.')],
    ]);
    const { dna, problems } = await importFile('export.zip', archive);
    expect(dna.map((d) => d.name)).toEqual(['a', 'b']);
    expect(problems).toEqual([]);
  });
});
