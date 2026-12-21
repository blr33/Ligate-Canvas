import { describe, expect, it } from 'vitest';
import { oligosToCsv, oligosToPrimers, parseOligoTable } from '../oligos';

describe('parseOligoTable', () => {
  it('reads a comma-separated file with a header', () => {
    const table = parseOligoTable('Name,Sequence,Notes\nM13 fwd,GTAAAACGACGGCCAGT,sequencing\n');
    expect(table.rows).toEqual([{ name: 'M13 fwd', sequence: 'GTAAAACGACGGCCAGT', notes: 'sequencing' }]);
    expect(table.columns).toMatchObject({ name: 'Name', sequence: 'Sequence' });
    expect(table.problems).toEqual([]);
  });

  it('reads tab-separated text, which is what a spreadsheet pastes', () => {
    const table = parseOligoTable('primer name\tseq\nP1\tATGCATGCATGC\nP2\tTTTTCCCCGGGG');
    expect(table.rows.map((r) => r.name)).toEqual(['P1', 'P2']);
  });

  it('works out the columns when there is no header', () => {
    const table = parseOligoTable('P1,ATGCATGCATGC\nP2,TTTTCCCCGGGG');
    expect(table.rows).toHaveLength(2);
    expect(table.rows[0]).toMatchObject({ name: 'P1', sequence: 'ATGCATGCATGC' });
  });

  it('turns RNA into DNA and upper-cases', () => {
    expect(parseOligoTable('Name,Sequence\nr1,auggcauggcau').rows[0]?.sequence).toBe('ATGGCATGGCAT');
  });

  it('keeps quoted commas inside a field', () => {
    const table = parseOligoTable('Name,Sequence,Notes\n"P1, old",ATGCATGCATGC,"use 10 µM, not 100"');
    expect(table.rows[0]?.name).toBe('P1, old');
    expect(table.rows[0]?.notes).toBe('use 10 µM, not 100');
  });

  it('reports a line whose sequence is not bases, and keeps the rest', () => {
    const table = parseOligoTable('Name,Sequence\nP1,ATGCATGCATGC\nP2,hello there');
    expect(table.rows).toHaveLength(1);
    expect(table.problems[0]).toContain('not bases');
  });

  it('numbers a repeated name rather than losing the row', () => {
    const table = parseOligoTable('Name,Sequence\nP1,ATGCATGCATGC\nP1,TTTTCCCCGGGG');
    expect(table.rows.map((r) => r.name)).toEqual(['P1', 'P1 2']);
    expect(table.problems[0]).toContain('More than one oligo');
  });

  it('says so when nothing can be read', () => {
    expect(parseOligoTable('').problems[0]).toBe('There was nothing to read.');
    expect(parseOligoTable('one,two\nthree,four').problems[0]).toBe('No column of bases was found.');
  });
});

describe('oligosToPrimers', () => {
  it('gives every oligo an id of its own', () => {
    const primers = oligosToPrimers([{ name: 'a', sequence: 'ATGC' }, { name: 'b', sequence: 'GCAT' }]);
    expect(new Set(primers.map((p) => p.id)).size).toBe(2);
  });
});

describe('oligosToCsv', () => {
  it('round-trips through the reader', () => {
    const primers = oligosToPrimers([{ name: 'P1, old', sequence: 'ATGCATGCATGC', notes: 'say "hi"' }]);
    const back = parseOligoTable(oligosToCsv(primers));
    expect(back.rows[0]).toMatchObject({ name: 'P1, old', sequence: 'ATGCATGCATGC', notes: 'say "hi"' });
  });
});
