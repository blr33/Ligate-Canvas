import {expect,test} from 'vitest';
import {parseGenBank,restorePrimerRecords,toGenBank} from '../genbank';
import {readRecord} from '../../ui/projectFiles';

const source=`LOCUS       Example 20 bp ds-DNA circular SYN
FEATURES             Location/Qualifiers
     primer          complement(1..8)
                     /label="Archive1"
                     /note="sequence: NNACGT
                     ACGT"
     primer_bind     3..10
                     /label="Archive2"
                     /sequence="acgtacgt"
     misc_feature    2..9
                     /label="Archive3"
                     /note="sequence: ACGTACGT"
     primer          2..9
                     /label="Archive4"
ORIGIN
        1 acgtacgtac gtacgtacgt
//`;

test('preserve explicit primer metadata in a GenBank round trip without inventing a repository',()=>{
  const first=parseGenBank(source)[0]!;
  for(const record of [first,parseGenBank(toGenBank(first))[0]!]){
    expect(record.features.map(f=>f.name)).toEqual(['Archive3','Archive4']);
    expect(record.primers).toHaveLength(2);
    expect(record.primers[0]).toMatchObject({name:'Archive1',sequence:'NNACGTACGT',overhang:2,site:{edge:0,strand:-1}});
    expect(record.primers[1]).toMatchObject({name:'Archive2',sequence:'ACGTACGT',site:{edge:10,strand:1}});
    expect(record.primers.every(p=>!p.oligoId)).toBe(true);
  }
});

test('a legacy local record restores saved primer metadata only once',()=>{
  const old=parseGenBank(source)[0]!;
  old.primers=[];
  old.features[1]!.notes={note:'sequence: ACGTACGT'};
  const loaded=readRecord(JSON.stringify(old));
  if(loaded.kind==='notebook'||loaded.kind==='protein')throw Error();
  expect(loaded.primers).toHaveLength(1);
  expect(restorePrimerRecords(loaded)).toBe(loaded);
  expect(old.features).toHaveLength(2);
});
