import {describe,expect,it} from 'vitest';
import {parseRecord,serializeRecord} from '../recordFile';
import type {Item} from '../types';

const item:Item={id:'r1',kind:'dna',name:'Example',seq:'',topology:'linear',features:[],history:[],primers:[]};

describe('portable record format',()=>{
  it('reads unversioned files and writes indented v1 JSON',()=>{
    const output=serializeRecord(parseRecord(JSON.stringify(item)));
    expect(output).toContain('\n  "format": "ligate.record"');
    expect(JSON.parse(output).version).toBe(1);
    expect(parseRecord(output)).toEqual(item);
  });
  it('preserves optional fields from other writers',()=>{
    const input={...item,custom:{source:'example'}};
    expect(parseRecord(serializeRecord(parseRecord(JSON.stringify(input))))).toEqual(input);
  });
  it('rejects incompatible formats without attempting a downgrade',()=>{
    expect(()=>parseRecord(JSON.stringify({...item,format:'ligate.record',version:2}))).toThrow(/Unsupported/);
    expect(()=>parseRecord(JSON.stringify({...item,format:'foreign',version:1}))).toThrow(/Unsupported/);
  });
});
