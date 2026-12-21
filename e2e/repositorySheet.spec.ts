import {test,expect} from '@playwright/test';
import {readFileSync} from 'node:fs';

test('paste a spreadsheet, review duplicates and edit extra columns',async({page,context})=>{
  await context.grantPermissions(['clipboard-read','clipboard-write']);
  await page.goto('/');
  await page.getByRole('button',{name:'Primer repository',exact:true}).click();
  await page.getByLabel('Expand repository').click();
  await page.evaluate(()=>navigator.clipboard.writeText('Name\tSequence\tTemplate\tNotes\nRow1\tACGTACGTACGT\tDemo\tFirst\nRow2\tACGTACGTACGT\tOther\tDuplicate\nRow3\tTTTTCCCCGGGG\tTest\tLast'));
  await page.getByLabel('New primer name').press('Control+v');
  const dialog=page.getByRole('dialog',{name:'Import primers'});
  await expect(dialog).toContainText('Duplicate sequence skipped');
  await expect(page.getByLabel('Name of Row1')).toHaveCount(0);
  await dialog.getByText('Import 2 primers').click();
  await expect(page.getByLabel('Template of Row1')).toHaveValue('Demo');
  await page.getByLabel('Template of Row1').fill('Updated');
  await page.getByLabel('Template of Row1').press('ArrowDown');
  await expect(page.getByLabel('Template of Row3')).toBeFocused();
  await page.getByLabel('Notes of Row1').fill('Revised');
  const download=page.waitForEvent('download');
  await page.getByLabel('Repository actions').click();
  await page.getByRole('button',{name:'Export CSV',exact:true}).click();
  const csv=readFileSync(await (await download).path(),'utf8');
  expect(csv).toContain('Name,Sequence,Notes,Template');
  expect(csv).toContain('Row1,ACGTACGTACGT,Revised,Updated');
  await page.getByText('Bulk upload',{exact:true}).click();
  await dialog.locator('input[type=file]').setInputFiles({name:'extra.csv',mimeType:'text/csv',buffer:Buffer.from('Name,Sequence\nNew,CCCCAAAAGGGG')});
  await dialog.getByText('Import 1 primer',{exact:true}).click();
  await expect(page.getByLabel('Name of New',{exact:true})).toBeVisible();
});

test('icon tooltips appear after 300 ms and dismiss on departure',async({page})=>{
  await page.goto('/');
  const tip=page.getByRole('tooltip');
  await page.getByRole('button',{name:'Primer repository',exact:true}).hover();
  await page.waitForTimeout(80);
  await expect(tip).toHaveCount(0);
  await expect(tip).toHaveText('Primer repository',{timeout:800});
  await page.getByRole('button',{name:'Annotations',exact:true}).hover();
  await expect(tip).toHaveCount(0);
  await expect(tip).toHaveText('Annotations');
  await page.mouse.move(200,20);
  await expect(tip).toHaveCount(0);
});

test('dark mode changes actual colors, persists and respects search defaults',async({page})=>{
  await page.emulateMedia({colorScheme:'light'});
  await page.goto('/');
  const gear=page.getByRole('button',{name:'Settings',exact:true});
  await gear.click();
  const settings=page.getByRole('dialog',{name:'Settings'});
  const color=()=>settings.evaluate(el=>getComputedStyle(el).backgroundColor);
  const light=await color();
  await settings.getByLabel('Dark mode').check();
  await expect.poll(color).not.toBe(light);
  await settings.getByLabel('Hover delay').selectOption('500');
  await settings.getByRole('button',{name:'Search',exact:true}).click();
  await settings.getByLabel('Default search level').selectOption('Files');
  await settings.getByLabel('Start in the current file').check();
  await page.reload();
  await gear.click();
  await expect(settings.getByLabel('Dark mode')).toBeChecked();
  await expect(settings.getByLabel('Hover delay')).toHaveValue('500');
  await settings.getByLabel('Dark mode').uncheck();
  await expect.poll(color).toBe(light);
  await settings.getByLabel('Close settings').click();
  await page.keyboard.press('Alt+f');
  await expect(page.getByRole('button',{name:'Files',exact:true})).toHaveAttribute('aria-pressed','true');
  await expect(page.getByRole('button',{name:'Search in pDemo'})).toContainText('Current file');
});

test('bulk upload accepts two clipboard columns without a header',async({page,context})=>{
  await context.grantPermissions(['clipboard-read','clipboard-write']);
  await page.goto('/');
  await page.getByRole('button',{name:'Primer repository',exact:true}).click();
  await page.getByText('Bulk upload',{exact:true}).click();
  await page.evaluate(()=>navigator.clipboard.writeText('AAAAAAAA\tACGT\nSecond\tGCTTA'));
  await page.getByLabel('Primer table').press('Control+v');
  await page.getByText('Import 2 primers',{exact:true}).click();
  await expect(page.getByLabel('Name of AAAAAAAA')).toHaveValue('AAAAAAAA');
  await expect(page.getByLabel('Name of Second')).toHaveValue('Second');
});

test('bulk upload previews dropped CSV files before import',async({page})=>{
  await page.goto('/');
  await page.getByRole('button',{name:'Primer repository',exact:true}).click();
  await page.getByText('Bulk upload',{exact:true}).click();
  const dialog=page.getByRole('dialog',{name:'Import primers'});
  const zone=dialog.getByRole('button',{name:'Browse CSV or TSV'});
  const drop=async(name:string)=>{
    const dataTransfer=await page.evaluateHandle(filename=>{
      const data=new DataTransfer();
      data.items.add(new File(['Name,Sequence,Notes\nExample,ACGT,"One, two"'],filename,{type:'text/csv'}));
      return data;
    },name);
    await zone.dispatchEvent('dragover',{dataTransfer});
    await zone.dispatchEvent('drop',{dataTransfer});
    await dataTransfer.dispose();
  };
  await drop('wrong.pdf');
  await expect(dialog.getByRole('alert')).toContainText('Choose a CSV');
  await drop('sheet.CSV');
  await expect(dialog.getByText('Previewing sheet.CSV')).toBeVisible();
  await expect(page.getByLabel('Name of Example')).toHaveCount(0);
  await dialog.getByRole('button',{name:'Import 1 primer',exact:true}).click();
  await expect(page.getByLabel('Notes of Example')).toHaveValue('One, two');
});

test('new rows, range copy and custom library order persist',async({page,context})=>{
  await context.grantPermissions(['clipboard-read','clipboard-write']);
  await page.goto('/');
  const open=page.getByRole('button',{name:'Primer repository',exact:true});
  await open.click();
  const sheet=page.getByLabel('Primer spreadsheet');
  const drafts=sheet.locator('[data-draft]');
  for(const [name,bases] of [['Alpha','ACGT'],['Beta','CCTA'],['Gamma','ATTT']]){
    await expect(drafts).toHaveCount(1);
    await page.getByLabel('New primer name').fill(name);
    await expect(drafts).toHaveCount(2);
    await page.getByLabel('New primer sequence').fill(bases);
    await page.getByLabel('New primer sequence').press('Enter');
    await expect(page.getByLabel('Name of '+name)).toBeVisible();
  }
  const a=(await page.getByLabel('Name of Alpha').boundingBox())!;
  const b=(await page.getByLabel('Sequence of Beta').boundingBox())!;
  await page.mouse.move(a.x+15,a.y+12);
  await page.mouse.down();
  await page.mouse.move(b.x+25,b.y+10,{steps:12});
  await page.mouse.up();
  await expect(sheet.locator('[data-range]')).toHaveCount(4);
  await page.keyboard.press('ControlOrMeta+c');
  await expect.poll(()=>page.evaluate(()=>navigator.clipboard.readText())).toBe('Alpha\tACGT\nBeta\tCCTA');
  const names=()=>sheet.locator('input[aria-label^="Name of "]').evaluateAll(inputs=>inputs.map(el=>(el as HTMLInputElement).value));
  await page.getByLabel('Move Gamma',{exact:true}).dragTo(page.getByLabel('Move Alpha',{exact:true}));
  await expect.poll(names).toEqual(['Gamma','Alpha','Beta']);
  await page.getByLabel('Move Beta',{exact:true}).press('Alt+ArrowUp');
  await expect.poll(names).toEqual(['Gamma','Beta','Alpha']);
  await expect.poll(()=>page.evaluate(()=>JSON.parse(localStorage.getItem('ligate.recovery.v1')||'{}').data?.oligos.map((o:{name:string})=>o.name))).toEqual(['Gamma','Beta','Alpha']);
  await page.reload();
  await open.click();
  await expect.poll(names).toEqual(['Gamma','Beta','Alpha']);
  const download=page.waitForEvent('download');
  await page.getByLabel('Repository actions').click();
  await page.getByText('Export CSV',{exact:true}).click();
  const csv=readFileSync(await (await download).path(),'utf8');
  expect(csv.indexOf('Gamma,')).toBeLessThan(csv.indexOf('Alpha,'));
  await page.getByLabel('Repository actions').click();
  await page.getByText('Sort by name',{exact:true}).click();
  await expect.poll(names).toEqual(['Alpha','Beta','Gamma']);
});

test('column layout persists, including custom cells, visibility and widths',async({page})=>{
  await page.goto('/');
  const open=page.getByRole('button',{name:'Primer repository',exact:true});
  await open.click();
  const sheet=page.getByLabel('Primer spreadsheet');
  await expect(sheet.locator('thead th')).toHaveText(['#','Name','Sequence (5′ → 3′)','Length','Tm','Notes','Date added','+']);
  await sheet.getByLabel('Add column').click();
  await page.getByLabel('Column name').fill('Template');
  await page.getByRole('dialog').getByRole('button',{name:'Add column'}).click();
  for(const [name,bases] of [['A','ACGTACGT'],['B','CCTA']]){
    await page.getByLabel('New primer name').fill(name);
    await page.getByLabel('New primer Template').fill('Demo');
    await page.getByLabel('New primer sequence').fill(bases);
    await page.getByLabel('New primer sequence').press('Enter');
  }
  await sheet.getByRole('button',{name:'Length',exact:true}).click();
  await expect(sheet.locator('tbody tr').first().getByLabel('Name of B')).toBeVisible();
  const notes=sheet.getByRole('button',{name:'Notes',exact:true});
  await notes.dragTo(sheet.getByRole('button',{name:'Name',exact:true}));
  await expect(sheet.locator('th').nth(1)).toHaveText('Notes');
  const handle=sheet.getByLabel('Resize Notes');
  const box=(await handle.boundingBox())!;
  const width=(await notes.boundingBox())!.width;
  await page.mouse.move(box.x+2,box.y+4);
  await page.mouse.down();
  await page.mouse.move(box.x+72,box.y+4,{steps:5});
  await page.mouse.up();
  await page.getByLabel('Repository actions').click();
  await page.getByText('Manage columns',{exact:true}).click();
  await page.getByRole('checkbox',{name:'Length'}).uncheck();
  await page.keyboard.press('Escape');
  await page.reload();
  await open.click();
  await expect(sheet.locator('th').nth(1)).toHaveText('Notes');
  expect((await notes.boundingBox())!.width).toBeGreaterThan(width+20);
  await expect(sheet.getByRole('button',{name:'Length',exact:true})).toHaveCount(0);
  await expect(sheet.getByLabel('Template of A')).toHaveValue('Demo');
});

test('row menu copies, duplicates, moves and confirms deletion',async({page,context})=>{
  await context.grantPermissions(['clipboard-read','clipboard-write']);
  await page.goto('/');
  await page.getByRole('navigation',{name:'Main'}).getByLabel('Create new').click();
  await page.getByRole('dialog').getByRole('button',{name:'Project',exact:true}).first().click();
  await page.getByLabel('Project name').fill('Trial');
  await page.getByRole('button',{name:'Create project'}).click();
  await page.getByRole('button',{name:'Primer repository',exact:true}).click();
  const scope=page.getByLabel('Primer repository scope');
  await scope.selectOption('');
  await page.getByLabel('New primer name').fill('Test');
  await page.getByLabel('New primer sequence').fill('ACGT');
  await page.getByLabel('New primer sequence').press('Enter');
  const run=async(name:string,command:string)=>{
    await page.getByLabel('Name of '+name,{exact:true}).click({button:'right'});
    await page.getByRole('menuitem',{name:command,exact:true}).click();
  };
  await run('Test','Copy');
  await expect.poll(()=>page.evaluate(()=>navigator.clipboard.readText())).toContain('Test\tACGT');
  await run('Test','Duplicate');
  await run('Test copy','Move to repository…');
  await page.getByLabel('Destination repository').selectOption({label:'Trial'});
  await page.getByRole('dialog').getByRole('button',{name:'Move'}).click();
  await expect(page.getByLabel('Name of Test copy')).toHaveCount(0);
  await scope.selectOption({label:'Project · Trial'});
  await run('Test copy','Delete');
  await page.getByRole('dialog').getByRole('button',{name:'Delete'}).click();
  await expect(page.getByLabel('Name of Test copy')).toHaveCount(0);
  await scope.selectOption('');
  await expect(page.getByLabel('Name of Test',{exact:true})).toHaveValue('Test');
});
