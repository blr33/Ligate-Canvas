import {it,expect} from 'vitest';
import type {Disk} from '../../ui/projectFiles';
import {locateRecords,inventory} from '../../ui/workspaceTree';

const records=[{id:'r1',path:'A/source.ligate'}];
it('refuses to guess when a missing file has two possible replacements',async()=>{
  const disk={read:async()=>JSON.stringify({id:'r1'})} as unknown as Disk;
  await expect(locateRecords(disk,new Set(['a.ligate','b.ligate']),records)).rejects.toThrow('Multiple copies');
});
it('does not recover missing records from snapshots or another workspace',async()=>{
  const disk={list:async(path:string)=>path?[['Ligate.project.json',false],['source.ligate',false]]:
    [['Ligate versions',true],['Nested',true],['manual.pdf',false]]} as unknown as Disk;
  const tree=await inventory(disk);
  expect(tree.files.size).toBe(0);
  await expect(locateRecords(disk,tree.files,records)).rejects.toThrow('Missing A/source.ligate');
});
it('refuses unsafe paths before reading any files',async()=>{
  await expect(locateRecords({} as Disk,new Set(),[{id:'r1',path:'../a.ligate'}])).rejects.toThrow('Invalid');
});
