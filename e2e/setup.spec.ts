import {test,expect} from '@playwright/test';

test.use({storageState:{cookies:[],origins:[]}});
test('new profile can skip setup, then choose a path from File Explorer',async({page})=>{
  await page.goto('/');
  const setup=page.getByRole('dialog',{name:/Where should Ligate/});
  await setup.getByText('Set up later',{exact:true}).click();
  await page.reload();
  await expect(page.getByLabel('Set project folder')).toBeVisible();
  await expect(setup).toHaveCount(0);
});

test('cancel, reject unrelated files, then connect a real workspace on first launch',async({page})=>{
  await page.goto('/');
  const setup=page.getByRole('dialog',{name:/Where should Ligate/});
  const choose=setup.getByRole('button',{name:'Choose folder…'});
  await page.evaluate(()=>{
    let count=0;
    Object.defineProperty(window,'showDirectoryPicker',{value:async()=>{
      if(++count===1)throw new DOMException('Canceled','AbortError');
      const root=await navigator.storage.getDirectory();
      if(count===2){
        await root.getFileHandle('Unrelated.txt',{create:true});
        return root;
      }
      return root.getDirectoryHandle('Lab workspace',{create:true});
    }});
  });
  await choose.click();
  await expect(choose).toBeEnabled();
  await expect(setup.getByRole('alert')).toHaveCount(0);
  await choose.click();
  await expect(setup.getByRole('alert')).toContainText('No files changed');
  await choose.click();
  await expect(setup).toHaveCount(0);
  await expect(page.getByText('Saved',{exact:true})).toBeVisible();
  await expect(page.getByText('Workspace · Lab workspace',{exact:true})).toBeVisible();
  expect(await page.evaluate(async()=>{
    const root=await navigator.storage.getDirectory();
    const folder=await root.getDirectoryHandle('Lab workspace');
    return (await folder.getFileHandle('Ligate.project.json')).name;
  })).toBe('Ligate.project.json');
  await page.reload();
  await expect(page.getByLabel('Set project folder')).toBeVisible();
  await expect(setup).toHaveCount(0);
});

test('new workspaces open the bundled pUC19 backbone offline',async({page})=>{
  await page.goto('/');
  await page.getByText('Set up later',{exact:true}).click();
  await expect(page.locator('[data-record-tab]')).toHaveText(/pUC19/);
  await expect(page.locator('[data-file-id]')).toContainText('2,686 bp');
  await page.getByRole('button',{name:'Split',exact:true}).click();
  const map=page.getByRole('img',{name:/Circular map of pUC19/});
  await map.getByText('MCS',{exact:true}).click();
  await expect(page.locator('[data-seq-editor]')).toHaveValue(/^.{57}$/);
  await expect(map.getByText('lacZ-alpha',{exact:true})).toBeVisible();
  await expect(map.getByText('AmpR',{exact:true})).toBeVisible();
});
