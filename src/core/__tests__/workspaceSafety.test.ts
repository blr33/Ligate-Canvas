import {it,expect,vi} from 'vitest';
import {strFromU8,unzipSync} from 'fflate';
import {Project,type Disk} from '../../ui/projectFiles';
import {portableZip} from '../../ui/Portable';
import {trackedOf,useStore,type Tracked} from '../../state/store';
import {replaceRange} from '../edit';
import {emptySequence} from '../sequence';

function fixture(){
  const data:Tracked={documents:[emptySequence('Record')],notes:[],proteins:[],folders:[],folderOf:{},
    oligos:[{id:'1',name:'One',sequence:'AAAA'}],alignments:[]};
  const files=new Map<string,string>();
  const disk:Disk={name:'local',mkdir:async()=>{},rmdir:async()=>{},
    list:async()=>[...files.keys()].filter(p=>!p.includes('/')).map(p=>[p,false]),
    read:vi.fn(async path=>files.get(path)??null),
    stamp:async path=>String(files.get(path)?.length),
    remove:async path=>{files.delete(path);},
    write:async(p,t,expected)=>{expect(files.get(p)??null).toEqual(expected);files.set(p,t);}};
  return {files,disk,data};
}

it('backs up external CSV bytes only after review and save',async()=>{
  const {files,disk,data}=fixture();
  await new Project(disk).save(data);
  const raw='Name,Sequence\nTwo,CCCC\n';
  files.set('Primers.csv',raw);
  const before=new Map(files);
  await expect(new Project(disk).open(async()=>null)).rejects.toMatchObject({name:'AbortError'});
  expect(files).toEqual(before);
  const reopened=new Project(disk);
  const next=await reopened.open(async c=>{
    expect(c.current[0]?.id).toBe('1');
    return [{id:'2',name:'Two',sequence:'CCCC'}];
  });
  expect(files).toEqual(before);
  await reopened.save(next!);
  expect([...files].some(([k,v])=>k.startsWith('CSV backup ')&&v===raw)).toBe(true);
  expect((await new Project(disk).open())?.oligos.map(p=>p.id)).toEqual(['1','2']);
});

it('skips unchanged file reads after a metadata check and verifies on demand',async()=>{
  const {disk,data,files}=fixture();
  const p=new Project(disk);
  await p.save(data);
  await p.externalChange();
  vi.mocked(disk.read).mockClear();
  expect(await p.externalChange()).toBeNull();
  expect(disk.read).not.toHaveBeenCalled();
  const path='Primers.csv';
  files.set(path,files.get(path)!.replace('One','Two'));
  expect(await p.externalChange(true)).toBe(path);
});

it('requires consent to omit missing versions and exports no broken references',async()=>{
  const {disk,data,files}=fixture();
  const p=new Project(disk);
  await p.save(data);
  const token=p.versions[0]!.token;
  files.delete('Ligate versions/'+token+'.ligate');
  await expect(portableZip(data,p)).rejects.toThrow('missing');
  const zip=unzipSync(await portableZip(data,p,true));
  const manifest=JSON.parse(strFromU8(zip['Ligate.project.json']!));
  expect(zip[manifest.records[0].path]).toBeTruthy();
  for(const v of manifest.versions)expect(zip['Ligate versions/'+v.token+'.ligate']).toBeTruthy();
  expect(p.versions[0]?.token).toBe(token);
});

it('protects tracked data even when a store action runs while locked',()=>{
  const {data}=fixture();
  const s=useStore.getState();
  s.loadProject(data);
  useStore.setState({readOnly:true});
  try{
    s.renameItem(data.documents[0]!.id,'Other');
    s.createFolder('Other');
    s.patchRecord(data.documents[0]!.id,{},true);
    expect(trackedOf(useStore.getState())).toEqual(data);
  }finally{useStore.setState({readOnly:false});}
});

it('applies one confirmed wrapped edit and keeps the untouched arc in order',()=>{
  const doc={...emptySequence('Ring'),topology:'circular' as const,seq:'TTCAAAAAAAAAGAA'};
  const next=replaceRange(doc,doc.seq.length-3,doc.seq.length+3,'');
  expect(next.seq).toBe(doc.seq.slice(3,-3));
  expect(next.history.length).toBe(doc.history.length+1);
});
