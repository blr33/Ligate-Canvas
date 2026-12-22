// Run from the root of either checkout. Ligate owns the shared source.
// Keep builds offline and independently reproducible by vendoring it in Canvas.
import {readFile,copyFile} from 'node:fs/promises';
import {join,resolve} from 'node:path';
const files=[
  'src/ui/WorkspaceTools.tsx','src/ui/ProjectLocation.tsx','src/ui/projectFiles.ts',
  'src/ui/CsvReview.tsx','src/ui/recovery.ts','src/ui/Versions.tsx','src/ui/Portable.ts',
  'src/ui/workspaceTree.ts','src/core/recordFile.ts','src/ui/siteSelection.ts',
  'src/core/__tests__/workspaceSafety.test.ts','e2e/workspaceTools.spec.ts',
  'scripts/workspace-core.mjs'
];
const canvas=JSON.parse(await readFile('package.json','utf8')).name==='ligate-canvas';
const other=resolve(process.argv[2]??(canvas?'../Ligate':'../Ligate-Canvas'));
const sync=process.argv[3]==='--sync';
if(sync&&!canvas)throw Error('Run --sync from the Canvas checkout.');
if(JSON.parse(await readFile(join(other,'package.json'),'utf8')).name!==(canvas?'ligate':'ligate-canvas'))
  throw Error('Expected the other application checkout.');
for(const path of files){
  const from=join(other,path);
  if((await readFile(path)).equals(await readFile(from)))continue;
  console.log(path);
  if(sync)await copyFile(from,path);
  else process.exitCode=1;
}
