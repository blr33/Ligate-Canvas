import {test,expect} from '@playwright/test';

test('project creation, nested folders and file menu actions persist on disk',async({page})=>{
  await page.goto('/');
  await page.evaluate(()=>{Object.defineProperty(window,'showDirectoryPicker',{value:()=>navigator.storage.getDirectory()});});
  const rail=page.getByRole('navigation',{name:'Main'});
  const tree=page.getByRole('complementary').filter({hasText:'File Explorer'});
  await rail.getByRole('button',{name:'File Explorer'}).click();
  await expect(tree).toHaveCount(0);
  await rail.getByRole('button',{name:'File Explorer'}).click();
  await tree.getByText('Set path…').click();
  const saved=()=>expect(page.getByText('Saved',{exact:true})).toBeVisible();
  await saved();
  await rail.getByLabel('Create new').click();
  await page.getByRole('dialog').getByRole('button',{name:'Project',exact:true}).first().click();
  await page.getByLabel('Project name').fill('Trial');
  await page.getByRole('button',{name:'Create project'}).click();
  const project=tree.locator('[data-folder-kind=project]').filter({hasText:'Trial'});
  await expect(project).toBeVisible();
  await page.keyboard.press('Control+Shift+n');
  await page.getByLabel('Entry title').fill('Day one');
  await saved();
  await project.click({button:'right'});
  await page.getByRole('menuitem',{name:'New folder…'}).click();
  await page.getByLabel('Folder name',{exact:true}).fill('Notes');
  await page.getByRole('button',{name:'Create folder'}).click();
  const act=async(file:string,action:string)=>{
    await tree.getByText(file,{exact:true}).click({button:'right'});
    await page.getByRole('menuitem',{name:action,exact:true}).click();
  };
  await act('Day one','Move to…');
  await page.getByLabel('Destination').selectOption({label:'Trial / Notes'});
  await page.getByRole('button',{name:'Move',exact:true}).click();
  await saved();
  await act('Day one','Rename…');
  await page.getByLabel('File name',{exact:true}).fill('Report');
  await page.getByRole('button',{name:'Rename',exact:true}).click();
  await saved();
  await act('Report','Copy to…');
  await page.getByLabel('Destination').selectOption({label:'Trial'});
  await page.getByRole('button',{name:'Create copy'}).click();
  await saved();
  const result=await page.evaluate(async()=>{
    const root=await navigator.storage.getDirectory();
    const dir=await root.getDirectoryHandle('Trial');
    const sub=await dir.getDirectoryHandle('Notes');
    const read=async(folder:FileSystemDirectoryHandle,name:string)=>JSON.parse(await (await (await folder.getFileHandle(name)).getFile()).text());
    const a=await read(sub,'Report.ligatenote'), b=await read(dir,'Report copy.ligatenote');
    return {different:a.id!==b.id,format:a.format,version:a.version,old:await dir.getFileHandle('Day one.ligatenote').then(()=>true,()=>false)};
  });
  expect(result).toEqual({different:true,format:'ligate.record',version:1,old:false});
});

test('reconnect a moved folder and renamed file by ID, keeping the new path and original content',async({page})=>{
  await page.goto('/');
  await page.evaluate(()=>{Object.defineProperty(window,'showDirectoryPicker',{value:()=>navigator.storage.getDirectory()});});
  const folder=page.getByLabel('Set project folder');
  await folder.click();
  await expect(page.getByText('Saved',{exact:true})).toBeVisible();
  const original=await page.evaluate(async()=>{
    const root=await navigator.storage.getDirectory();
    const old=await root.getDirectoryHandle('Example project');
    const text=await (await (await old.getFileHandle('pDemo.ligate')).getFile()).text();
    const dest=await root.getDirectoryHandle('Renamed',{create:true});
    const out=await (await dest.getFileHandle('My record.ligate',{create:true})).createWritable();
    await out.write(text);await out.close();
    await old.removeEntry('pDemo.ligate');
    await root.removeEntry('Example project');
    const index=JSON.parse(await (await (await root.getFileHandle('Ligate.project.json')).getFile()).text());
    return {text,folder:index.folders[0].id};
  });
  const dialog=page.waitForEvent('dialog');
  const opening=folder.click();
  const prompt=await dialog;
  await prompt.accept();
  await opening;
  expect(prompt.message()).toContain('1 moved');
  await expect(page.getByText('Renamed',{exact:true})).toBeVisible();
  await expect(page.getByText('Saved',{exact:true})).toBeVisible();
  const result=await page.evaluate(async()=>{
    const root=await navigator.storage.getDirectory();
    const index=JSON.parse(await (await (await root.getFileHandle('Ligate.project.json')).getFile()).text());
    const d=await root.getDirectoryHandle('Renamed');
    return {folder:index.folders[0].id,path:index.records[0].path,
      text:await (await (await d.getFileHandle('My record.ligate')).getFile()).text(),
      recreated:await root.getDirectoryHandle('Example project').then(()=>true,()=>false)};
  });
  expect(result).toEqual({...original,path:'Renamed/My record.ligate',recreated:false});
});

test('do not initialize an unrelated directory',async({page})=>{
  await page.goto('/');
  await page.evaluate(async()=>{
    const root=await navigator.storage.getDirectory();
    await root.getFileHandle('unrelated.txt',{create:true});
    Object.defineProperty(window,'showDirectoryPicker',{value:()=>root});
  });
  await page.getByLabel('Set project folder').click();
  await expect(page.getByRole('alert')).toContainText('Choose an empty folder');
  expect(await page.evaluate(async()=> (await navigator.storage.getDirectory()).getFileHandle('Ligate.project.json').then(()=>true,()=>false))).toBe(false);
});

test('compact explorer reveals the active path and import help preserves the destination',async({page})=>{
  await page.goto('/');
  const tree=page.getByRole('complementary').filter({hasText:'File Explorer'});
  await expect(tree.getByLabel('Active file path')).toContainText('Example project / pDemo');
  await tree.getByLabel('Collapse all folders').click();
  await expect(tree.locator('[data-file-id]')).toHaveCount(0);
  await tree.getByLabel('Reveal active file').click();
  await expect(tree.locator('[aria-current=true]')).toBeFocused();
  await page.keyboard.press('ArrowLeft');
  await expect(tree.getByRole('button',{name:'Example project',exact:true})).toBeFocused();
  await tree.getByText('Project import help').click();
  const dialog=page.getByRole('dialog');
  await expect(dialog.getByText('Prepare an export')).toBeVisible();
  await dialog.getByLabel('New folder').fill('Trial folder');
  for(let i=0;i<3;i++)await dialog.getByText('Next',{exact:true}).click();
  await dialog.getByText('Done',{exact:true}).click();
  await expect(dialog).toContainText('Browser storage / Trial folder');
  await dialog.getByRole('button',{name:'Help',exact:true}).click();
  await expect(dialog.getByLabel('Project import guide')).toBeVisible();
});

test('closing File Explorer keeps the active entry and filter',async({page})=>{
  await page.goto('/');
  const close=page.getByRole('button',{name:'Close File Explorer'});
  const toggle=page.getByRole('button',{name:'File Explorer',exact:true});
  await expect(close).toBeVisible();
  await page.keyboard.press('Control+Shift+n');
  const text=page.getByLabel('Entry text');
  await text.fill('Unsaved work');
  const filter=page.getByPlaceholder('Filter workspace file names');
  await filter.fill('pDemo');
  await close.click();
  await expect(close).toBeHidden();
  await expect(toggle).toHaveAttribute('aria-pressed','false');
  await expect(text).toHaveText('Unsaved work');
  await toggle.click();
  await expect(close).toBeVisible();
  await expect(filter).toHaveValue('pDemo');
  await expect(text).toHaveText('Unsaved work');
});

test('project primer directory defaults to Global and follows the assigned local folder',async({page})=>{
  await page.goto('/');
  const connect=async()=>{
    await page.evaluate(()=>{Object.defineProperty(window,'showDirectoryPicker',{value:()=>navigator.storage.getDirectory()});});
    await page.getByLabel('Set project folder').click();
    await expect(page.getByText('Saved',{exact:true})).toBeVisible();
  };
  const project=page.locator('[data-folder-kind=project]').filter({hasText:'Example project'});
  const menu=async(action:string)=>{
    await project.click({button:'right'});
    await page.getByRole('menuitem',{name:'Primer directory',exact:true}).click();
    await page.getByRole('menuitem',{name:action,exact:true}).click();
  };
  const scope=page.getByLabel('Primer repository scope');
  await connect();
  await menu('Open primer directory');
  await expect(scope).toHaveValue('');
  await page.getByLabel('Close repository').click();
  await project.click({button:'right'});
  await page.getByRole('menuitem',{name:'New folder…'}).click();
  await page.getByLabel('Folder name',{exact:true}).fill('Shared');
  await page.getByRole('button',{name:'Create folder'}).click();
  await menu('Assign primer directory…');
  await page.getByLabel('Primer directory',{exact:true}).selectOption({label:'Example project / Shared'});
  await page.getByText('Assign and open').click();
  await expect(page.getByText(/Example project\/Shared\/Primers.csv/)).toBeVisible();
  const id=await scope.inputValue();
  expect(id).toBeTruthy();
  await page.getByLabel('New primer name').fill('Sample');
  await page.getByLabel('New primer sequence').fill('ACGTACGTACGT');
  await page.getByRole('button',{name:'add',exact:true}).click();
  await expect(page.getByText('Saved',{exact:true})).toBeVisible();
  const csv=await page.evaluate(async()=>{
    const root=await navigator.storage.getDirectory();
    const parent=await root.getDirectoryHandle('Example project');
    const dir=await parent.getDirectoryHandle('Shared');
    return (await (await dir.getFileHandle('Primers.csv')).getFile()).text();
  });
  expect(csv).toContain('Sample');
  await page.reload();
  page.once('dialog',d=>d.accept());
  await connect();
  await page.getByRole('button',{name:'Primer repository',exact:true}).click();
  await expect(scope).toHaveValue(id);
  await expect(page.getByLabel('Name of Sample')).toBeVisible();
  await page.getByLabel('Close repository').click();
  await menu('Assign primer directory…');
  await page.getByLabel('Primer directory',{exact:true}).selectOption('');
  await page.getByText('Assign and open').click();
  await expect(scope).toHaveValue('');
  await expect(page.getByLabel('Name of Sample')).toHaveCount(0);
  await scope.selectOption(id);
  await expect(page.getByLabel('Name of Sample')).toBeVisible();
});
