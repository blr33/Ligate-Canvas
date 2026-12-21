import { test, expect } from '@playwright/test';
import {readFileSync} from 'node:fs';

test.beforeEach(async ({page})=>{
  await page.goto('/');
  await page.locator('[data-seq-editor]').waitFor({state:'attached'});
});

test('paste a notebook range and attach selected sheet rows once',async ({page,context})=>{
  await context.grantPermissions(['clipboard-read','clipboard-write']);
  await page.keyboard.press('Control+Shift+n');
  await page.getByRole('button',{name:'Insert',exact:true}).click();
  await page.getByText('Add table',{exact:true}).click();
  await page.getByText('Full screen',{exact:true}).click();
  await page.evaluate(()=>navigator.clipboard.writeText('Name\tSequence\nExample\tTTTACACTTTATGCTTCCGGCTCG\nOther\tGTAAAACGACGGCCAGT'));
  await page.getByLabel('Column 1 heading').press('Control+v');
  await expect(page.getByLabel('Row 1, Name')).toHaveValue('Example');
  await page.getByLabel('Row 1, Name').click();
  await page.getByLabel('Row 2, Sequence').click({modifiers:['Shift']});
  await page.keyboard.press('Control+c');
  expect(await page.evaluate(()=>navigator.clipboard.readText())).toBe('Example\tTTTACACTTTATGCTTCCGGCTCG\nOther\tGTAAAACGACGGCCAGT');
  await page.getByText('Done',{exact:true}).click();
  await page.getByLabel('Collapse table').click();
  await expect(page.getByLabel('Row 1, Name')).toBeHidden();
  await page.getByRole('complementary').getByText('pDemo',{exact:true}).first().click();
  await page.getByRole('button',{name:'Primers',exact:true}).click();
  await page.getByText('Attach existing').click();
  await page.getByLabel('Primer source').selectOption('0');
  await expect(page.getByLabel('Attach Other')).toBeDisabled();
  await page.getByLabel('Attach Example').check();
  await page.getByText('Attach selected (1)').click();
  await page.getByRole('tab',{name:'Repository'}).click();
  await expect(page.getByLabel('Name of Example')).toBeVisible();
  await page.getByText('Attach existing').click();
  await expect(page.getByLabel('Attach Example')).toBeDisabled();
  await page.getByText('Cancel',{exact:true}).click();
  await page.getByRole('button',{name:'Export files'}).click();
  await page.getByLabel('File format').selectOption('csv');
  const ready=page.waitForEvent('download');
  await page.getByText('Download pDemo-primers.csv').click();
  const file=readFileSync(await (await ready).path(),'utf8');
  expect(file).toContain('Example');
  expect(file).not.toContain('Other');
});

test('change alignment limits and inspect the aligned text',async ({page})=>{
  await page.getByRole('menuitem',{name:'Primers',exact:true}).click();
  await page.getByRole('menuitem',{name:/Attach from Primer Sheet/}).click();
  await page.getByLabel('Primer source').selectOption('file');
  await page.getByLabel('Paste primer sheet').fill('Name,Sequence\nTest,TTTACACTTTATGACTTCCGGCTCG');
  await expect(page.getByText('No full match within limits')).toBeVisible();
  await page.getByLabel('Max gap bases').fill('1');
  await page.locator('summary').filter({hasText:'Forward'}).first().click();
  await expect(page.locator('pre:visible').first()).toContainText('TTTACACTTTATG-CTTCCGGCTCG');
  await page.getByLabel('Max gap bases').fill('0');
  await page.getByLabel('Paste primer sheet').fill('Name,Sequence\nTest,TTTACACTTTATGATTCCGGCTCG');
  await page.getByLabel('Max mismatches').fill('1');
  await expect(page.locator('summary').filter({hasText:/Forward.*1 mismatch/})).toBeVisible();
});

test('translation visibility is local and exports retain hidden annotations',async ({page})=>{
  await page.getByRole('button',{name:'Annotations',exact:true}).click();
  await page.getByRole('button',{name:'Translations',exact:true}).click();
  await page.getByLabel('Find annotation').fill('AmpR');
  await page.getByLabel('Show AmpR',{exact:true}).uncheck();
  await expect(page.getByRole('button',{name:/^AmpR, M1/})).toHaveCount(0);
  const bar=page.locator('[data-line]').getByRole('button',{name:'AmpR',exact:true}).first();
  await expect(bar).toBeVisible();
  await page.getByRole('button',{name:'Translations',exact:true}).click();
  await page.getByLabel('Show AmpR',{exact:true}).uncheck();
  await expect(bar).toBeHidden();
  await page.getByRole('button',{name:'Export files'}).click();
  const ready=page.waitForEvent('download');
  await page.getByText('Download pDemo.gb').click();
  expect(readFileSync(await (await ready).path(),'utf8')).toContain('/label="AmpR"');
});

test('create from selection, switch strand, save and return to the same selection',async ({page})=>{
  await page.locator('[data-line]').getByRole('button',{name:'lac promoter',exact:true}).first().click();
  const editor = page.locator('[data-seq-editor]');
  const before = await editor.inputValue();
  await page.getByRole('menuitem',{name:'Primers',exact:true}).click();
  await page.getByRole('menuitem',{name:'Create Primer from Selection…'}).click();
  await page.getByLabel('Strand',{exact:true}).selectOption('-1');
  await expect(page.locator('summary').filter({hasText:'Reverse'})).toBeVisible();
  await page.getByLabel('Save to repository').check();
  await page.getByLabel('Name',{exact:true}).fill('From selection');
  await page.getByLabel('Name',{exact:true}).press('Enter');
  await expect(editor).toHaveValue(before);
  await page.getByRole('button',{name:'Primers',exact:true}).click();
  await page.getByRole('tab',{name:'Repository'}).click();
  await expect(page.getByLabel('Name of From selection')).toBeVisible();
});

test('drag range, fill and print landscape',async ({page})=>{
  await page.keyboard.press('Control+Shift+n');
  await page.getByRole('button',{name:'Insert',exact:true}).click();
  await page.getByText('Add table',{exact:true}).click();
  const first=page.getByLabel('Row 1, Sample');
  await first.fill('value');
  await first.hover();
  await page.mouse.down();
  await page.getByLabel('Row 2, Reading').hover();
  await page.mouse.up();
  await page.getByText('Fill down',{exact:true}).click();
  await expect(page.getByLabel('Row 2, Sample')).toHaveValue('value');
  await page.getByLabel('Note actions').click();
  await page.getByText('Print note',{exact:true}).click();
  await page.getByLabel('Paper').selectOption('A4');
  await page.getByLabel('Landscape').check();
  await expect.poll(()=>page.frameLocator('iframe').locator('style').textContent()).toContain('A4 landscape');
});

test('copy a record, zoom its map, select a label and fit again',async ({page})=>{
  await page.locator('[data-record-tab]').first().click({button:'right'});
  await page.getByRole('menuitem',{name:'Copy to…'}).click();
  await page.getByLabel('Copy name').fill('Map test');
  await page.getByLabel('Destination').selectOption('');
  await page.getByRole('button',{name:'Create copy'}).click();
  await page.getByRole('button',{name:'Plasmid',exact:true}).click();
  const map=page.getByRole('img',{name:'Circular map of Map test'});
  const original=await map.boundingBox();
  await page.getByLabel('Zoom in',{exact:true}).click();
  await expect.poll(async()=>(await map.boundingBox())!.width).toBeGreaterThan(original!.width);
  await map.getByText('AmpR',{exact:true}).click();
  await expect(page.locator('footer')).toContainText('Start');
  await page.getByLabel('Fit map').click();
  await expect.poll(async()=>(await map.boundingBox())!.width).toBe(original!.width);
});

test('cell alignment survives save, reopen and print',async ({page})=>{
  await page.keyboard.press('Control+Shift+n');
  await page.getByRole('button',{name:'Insert',exact:true}).click();
  await page.getByText('Add table',{exact:true}).click();
  const cell=page.getByLabel('Row 1, Sample');
  await cell.fill('Centered');
  await page.getByLabel('Row 2, Reading').click({modifiers:['Shift']});
  await page.getByLabel('Align cells').selectOption('center');
  await expect(page.getByLabel('Row 2, Reading')).toHaveCSS('text-align','center');
  const ready=page.waitForEvent('download');
  await page.getByLabel('Note actions').click();
  await page.getByText('Save note',{exact:true}).click();
  const path=await (await ready).path();
  await page.reload();
  await page.locator('input[type=file]').first().setInputFiles({name:'Test.ligatenote',mimeType:'application/json',buffer:readFileSync(path)});
  await expect(cell).toHaveCSS('text-align','center');
  await page.getByLabel('Note actions').click();
  await page.getByText('Print note',{exact:true}).click();
  await expect(page.frameLocator('iframe').getByText('Centered')).toHaveCSS('text-align','center');
});
