import {test,expect} from '@playwright/test';
test('workspace fields, favorites, read-only mode and reversible trash',async({page})=>{
  await page.goto('/');
  await page.locator('[data-record-tab]').first().waitFor();
  const tools=page.getByRole('button',{name:'Workspace tools'});
  await tools.click();
  const panel=page.getByRole('dialog',{name:'Workspace',exact:true});
  const button=(name:string)=>panel.getByRole('button',{name,exact:true}).first();
  await panel.locator('tbody button').first().click();
  await panel.getByLabel('File list').selectOption('Favorites');
  await button('Details').click();
  await button('Add field').click();
  await panel.getByLabel('Field name').fill('Inventory');
  await panel.getByLabel('Field value').fill('Rack 5');
  await button('Apply fields').click();
  await button('Files').click();
  await expect(panel).toContainText('Rack 5');
  await panel.getByLabel('Read-only mode').check();
  await expect(button('Move to Trash')).toBeDisabled();
  await panel.getByLabel('Read-only mode').uncheck();
  await button('Move to Trash').click();
  await button('Trash').click();
  await button('Restore').click();
  await expect(panel).toContainText('No files here');
  await button('Health').click();
  await expect(panel).toContainText('No issues found');
  await button('Display').click();
  await button('Enter focus mode').click();
  await expect(page.getByRole('navigation',{name:'Main'})).toBeHidden();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('navigation',{name:'Main'})).toBeVisible();
  await expect(page.getByText('Saved locally',{exact:true})).toBeVisible();
  await page.evaluate(()=>localStorage.removeItem('ligate.recovery.v1'));
  await page.reload();
  await tools.click();
  await expect(panel).toContainText('Rack 5');
});

test('independent backup writes a real workspace with history',async({page})=>{
  await page.goto('/');
  await page.locator('[data-record-tab]').first().waitFor();
  await page.evaluate(()=>{
    Object.defineProperty(window,'showDirectoryPicker',{value:async()=>
      (await navigator.storage.getDirectory()).getDirectoryHandle('Backups',{create:true})});
  });
  await page.getByRole('button',{name:'Workspace tools'}).click();
  const panel=page.getByRole('dialog',{name:'Workspace',exact:true});
  await panel.getByRole('button',{name:'Backups',exact:true}).click();
  await panel.getByRole('button',{name:'Choose backup folder'}).click();
  await expect(panel).toContainText('Backup saved');
  await panel.getByLabel('Backup schedule').selectOption('15');
  await page.evaluate(async()=>{
    const dir=await (await navigator.storage.getDirectory()).getDirectoryHandle('Backups');
    const file=await (await dir.getFileHandle('Ligate.project.json')).getFile();
    const data=JSON.parse(await file.text());
    const history=await dir.getDirectoryHandle('Ligate versions');
    await history.getFileHandle(data.versions[0].token+'.ligate');
  });
});
