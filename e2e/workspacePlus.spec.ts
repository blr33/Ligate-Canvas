import {expect,test,type Page} from '@playwright/test';
import {readFileSync} from 'node:fs';
import {unzipSync,strFromU8} from 'fflate';

async function download(page:Page,button:string){
  const event=page.waitForEvent('download');
  await page.getByRole('button',{name:button,exact:true}).click();
  return readFileSync(await (await event).path());
}

test('browse, preview and take a portable snapshot',async({page})=>{
  await page.goto('/');
  const record=page.locator('[data-file-id]').getByText('pDemo',{exact:true});
  await record.press('Space');
  await expect(page.getByRole('dialog')).toContainText('Quick Look');
  await page.keyboard.press('Escape');
  await record.click({button:'right'});
  await page.getByRole('menuitem',{name:'Add favorite'}).click();
  await page.getByLabel('Smart folders').selectOption('Favorites');
  await expect(record).toBeVisible();
  const archive=unzipSync(await download(page,'Download workspace ZIP'));
  const index=JSON.parse(strFromU8(archive['Ligate.project.json']!));
  expect(index.format).toBe('ligate.workspace');
  expect(JSON.parse(strFromU8(archive[index.records[0].path]!)).name).toBe('pDemo');
});

test('save a standalone map and toggle overview',async({page})=>{
  await page.goto('/');
  await page.getByLabel('Toggle minimap').click();
  await expect(page.getByLabel('Sequence minimap')).toHaveCount(0);
  await page.getByRole('button',{name:'Plasmid',exact:true}).click();
  await page.getByLabel('Visibility options').click();
  await page.getByLabel('Map style').selectOption('Monochrome');
  const svg=(await download(page,'Save SVG')).toString();
  expect(svg).toContain('<svg');
  expect(svg).toContain('pDemo');
  expect(svg).toContain('viewBox');
});

test('notebook links survive switching panes and export',async({page})=>{
  await page.goto('/');
  await page.getByRole('button',{name:'Sequence map',exact:true}).waitFor();
  await page.keyboard.press('Control+Shift+n');
  await page.getByLabel('Entry title').fill('Observations');
  await page.getByLabel('Entry text').pressSequentially('Reference [[');
  await page.getByRole('dialog').getByRole('button',{name:/pDemo/}).click();
  await page.getByLabel('Note actions').click();
  expect((await download(page,'Export Markdown')).toString()).toContain('[[pDemo]]');
  await page.getByLabel('Open beside',{exact:true}).click();
  await page.getByRole('menuitem',{name:'pDemo'}).click();
  await page.getByRole('button',{name:'Swap'}).click();
  await expect(page.getByRole('complementary',{name:'Companion'})).toContainText('Observations');
  await page.getByLabel('Lineage and links').click();
  await expect(page.getByRole('dialog')).toContainText('Observations');
});

test('map spreadsheet headers, fill metadata, restore a named filter',async({page})=>{
  await page.goto('/');
  await page.getByRole('button',{name:'Primer repository',exact:true}).click();
  await page.getByLabel('Expand repository').click();
  await page.getByText('Bulk upload',{exact:true}).click();
  await page.getByLabel('Primer table').fill('Code,Group,Letters\nRow1,One,ACGTACGTACGT\nRow2,Two,TTTTCCCCGGGG');
  await page.getByLabel('Map header columns').check();
  await page.getByLabel('Map sequence',{exact:true}).selectOption('2');
  await page.getByText('Import 2 primers',{exact:true}).click();
  await page.getByLabel('Add column',{exact:true}).click();
  await page.getByLabel('Column name').fill('Checked');
  await page.getByLabel('Column type').selectOption('Checkbox');
  await page.getByRole('dialog').getByRole('button',{name:'Add column'}).click();
  const first=page.getByLabel('Checked of Row1');
  await first.check();
  await first.press('Shift+ArrowDown');
  await first.press('Control+d');
  await expect(page.getByLabel('Checked of Row2')).toBeChecked();
  await page.getByLabel('Repository actions').click();
  await page.getByText('Filters & views').click();
  await page.getByLabel('Search column').selectOption('field:Group');
  await page.getByLabel('Search primers').fill('One');
  await page.getByPlaceholder('View name').fill('First');
  await page.getByText('Save view',{exact:true}).click();
  await page.getByLabel('Search primers').clear();
  await page.getByLabel('Saved views').selectOption('0');
  await expect(page.getByLabel('Name of Row2')).toHaveCount(0);
  await expect(first).toBeChecked();
});
