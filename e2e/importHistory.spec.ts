import {test,expect,type Page} from '@playwright/test';

test.beforeEach(async({page})=>{
  await page.goto('/');
  await page.locator('[data-record-tab]').first().waitFor();
});

async function drop(page:Page,selector:string,file:string,base64:string){
  const transfer=await page.evaluateHandle(({file,base64})=>{
    const dt=new DataTransfer();
    dt.items.add(new File([Uint8Array.from(atob(base64),c=>c.charCodeAt(0))],file));
    return dt;
  },{file,base64});
  await page.locator(selector).dispatchEvent('drop',{dataTransfer:transfer});
}

test('import a folder tree with a sequence, attachment and unsafe path as one step',async({page})=>{
  await drop(page,'[aria-label="Import ZIP or folder"]','Archive.zip','UEsDBBQAAAAIAAAAIQBJwAZBFgAAABQAAAAVAAAARm9sZGVyL05vdGVzL2ZpbGUuY3N280vMTdUJS8wpTeVKrUjMLchJ1TEEAFBLAwQUAAAACAAAACEAyo4cKQ8AAAAUAAAADQAAAEZvbGRlci9kb2MuZmGzC0pNzi9K4XJ0dg+BYQBQSwMEFAAAAAgAAAAhAAx+f9gGAAAABAAAAAkAAAAuLi91bnNhZmUrSS0uAQBQSwECFAMUAAAACAAAACEAScAGQRYAAAAUAAAAFQAAAAAAAAAAAAAAgAEAAAAARm9sZGVyL05vdGVzL2ZpbGUuY3N2UEsBAhQDFAAAAAgAAAAhAMqOHCkPAAAAFAAAAA0AAAAAAAAAAAAAAIABSQAAAEZvbGRlci9kb2MuZmFQSwECFAMUAAAACAAAACEADH5/2AYAAAAEAAAACQAAAAAAAAAAAAAAgAGDAAAALi4vdW5zYWZlUEsFBgAAAAADAAMAtQAAALAAAAAAAA==');
  const modal=page.getByRole('dialog',{name:'Import project files'});
  await expect(modal).toContainText('Skipped unsafe path');
  await expect(modal).toContainText('Folder/Notes/file.csv');
  await modal.getByRole('button',{name:'Import 2 records'}).click();
  const folder=page.getByRole('button',{name:'Archive',exact:true});
  await expect(folder).toBeVisible();
  await page.getByRole('button',{name:'Undo',exact:true}).click();
  await expect(folder).toHaveCount(0);
  await page.getByRole('button',{name:'Redo',exact:true}).click();
  await page.getByRole('complementary').getByText('file.csv',{exact:true}).click();
  const pending=page.waitForEvent('download');
  await page.getByText('Download original · file.csv').click();
  expect((await pending).suggestedFilename()).toBe('file.csv');
  await expect(page.getByText('Saved locally',{exact:true})).toBeVisible();
  await page.reload();
  await expect(page.getByRole('button',{name:'Collapse Notes',exact:true})).toBeVisible();
});

test('versions survive reload and open as independent copies',async({page})=>{
  await page.keyboard.press('Control+Shift+n');
  await page.getByLabel('Entry title').fill('First title');
  await page.getByLabel('Entry text').fill('First version');
  await expect(page.getByText('Saved locally',{exact:true})).toBeVisible();
  await page.getByLabel('Entry title').fill('Second title');
  await page.getByLabel('Note actions').click();
  await page.getByRole('button',{name:'Save note',exact:true}).click();
  await expect(page.getByText('Saved locally',{exact:true})).toBeVisible();
  await page.reload();
  await page.locator('[data-record-tab]').filter({hasText:'Second title'}).click({button:'right'});
  await page.getByRole('menuitem',{name:'Version history'}).click();
  const versions=page.getByRole('dialog').locator('li');
  await expect(versions.first()).toContainText('Save ·');
  await expect(versions.last()).toContainText('Autosave ·');
  await versions.last().getByText('Open copy').click();
  await expect(page.getByLabel('Entry title')).toHaveValue('First title restored');
  await expect(page.getByLabel('Entry text')).toContainText('First version');
});

test('create forward primer shows errors, colors, and persisted placement',async({page})=>{
  await page.locator('[data-line]').getByRole('button',{name:'lac promoter',exact:true}).first().click();
  await page.getByRole('button',{name:'Create',exact:true}).click();
  await page.getByRole('menuitem',{name:'Primer',exact:true}).hover();
  await page.getByRole('menuitem',{name:'Forward',exact:true}).click();
  const dialog=page.getByRole('dialog');
  const field=dialog.locator('textarea');
  const original=await field.inputValue();
  await expect(dialog).toContainText('Enter a primer name');
  await dialog.getByLabel('Name',{exact:true}).fill('Pinned');
  await field.fill(original.replace(/./g,x=>x==='A'?'T':'A'));
  await expect(dialog).toContainText('No bases match');
  await expect(dialog.getByRole('button',{name:'Add',exact:true})).toBeDisabled();
  await field.fill('AAA'+original.slice(0,-2)+(original.at(-2)==='T'?'C':'T')+original.at(-1));
  await expect(dialog.locator('[data-preview=tail]')).toHaveCount(3);
  await expect(dialog.locator('[data-preview=mismatch]')).toHaveCSS('background-color','rgba(0, 0, 0, 0)');
  await expect(dialog).toContainText('1 base differs');
  await dialog.getByRole('button',{name:'Add',exact:true}).click();
  const hit=page.locator('[data-primer-id]').filter({hasText:'Pinned'});
  await expect(hit.first()).toHaveAttribute('data-site-start','780');
  await expect(page.getByText('Saved locally',{exact:true})).toBeVisible();
  await page.reload();
  await expect(hit.locator('[data-pairing=mismatch]')).toHaveCount(1);
  await expect(hit.first()).toHaveAttribute('data-site-end','847');
});

test('sheet source, headings and extra columns are visible and searchable',async({page})=>{
  await page.getByRole('button',{name:'Primers',exact:true}).click();
  await page.getByText('Attach existing').click();
  await page.getByLabel('Primer source').selectOption('file');
  await page.getByLabel('Paste primer sheet').fill("Name\tSequence (5' -> 3')\tParent plasmid\tOrdered?\nExample\tacgtacgtacgt\tProject42\ty");
  await expect(page.getByText('Clipboard / Pasted sheet')).toBeVisible();
  await page.getByLabel('Filter primers').fill('Project42');
  const table=page.getByRole('table',{name:'Primer sheet'});
  await expect(table).toContainText('Ordered?');
  await expect(table).toContainText('acgtacgtacgt');
  await table.getByLabel('Attach Example').check();
  await page.getByText('Attach selected (1)').click();
  await page.getByRole('tab',{name:'Repository'}).click();
  await expect(page.getByLabel('Name of Example')).toBeVisible();
});

test('launcher, alignment drop and new AA sequence reverse direction',async({page})=>{
  await page.getByRole('navigation',{name:'Main'}).getByLabel('Create new').click();
  await page.getByLabel('Search creation commands').fill('alignment');
  await page.getByText('New DNA / RNA alignment',{exact:true}).click();
  await drop(page,'[data-file-drop]','check.fasta',Buffer.from('>Dropped\nACGTACGTACGTACGTACGT').toString('base64'));
  await expect(page.getByRole('checkbox',{name:/Dropped/})).toBeChecked();
  await expect(page.locator('[data-record-tab]')).toHaveCount(1);
  await page.getByRole('button',{name:'Cancel',exact:true}).click();
  await page.getByRole('button',{name:'Create',exact:true}).click();
  await page.getByRole('menuitem',{name:'New AA sequence'}).hover();
  await page.getByRole('menuitem',{name:'Reverse',exact:true}).click();
  await expect(page.getByRole('dialog')).toContainText('Reverse strand');
});

test('folder versions persist in the project and open independently',async({page})=>{
  await page.evaluate(()=>Object.defineProperty(window,'showDirectoryPicker',{value:()=>navigator.storage.getDirectory()})&&true);
  const folder=page.getByLabel('Set project folder');
  await folder.click();
  await expect(page.getByText('Saved',{exact:true})).toBeVisible();
  await page.keyboard.press('Control+s');
  await expect(page.getByText('Saved',{exact:true})).toBeVisible();
  page.once('dialog',d=>d.accept());
  await folder.click();
  await expect(page.getByText('Saved',{exact:true})).toBeVisible();
  await page.getByRole('button',{name:'History',exact:true}).click();
  const versions=page.getByRole('button',{name:'Open copy',exact:true});
  await expect(versions).toHaveCount(2);
  const tokens=await page.evaluate(async()=>{
    const dir=await navigator.storage.getDirectory();
    const file=await (await dir.getFileHandle('Ligate.project.json')).getFile();
    return JSON.parse(await file.text()).versions.map((v:{token:string})=>v.token);
  });
  expect(tokens).toHaveLength(2);
  expect(new Set(tokens).size).toBe(1);
  await versions.last().click();
  await expect(page.locator('[data-record-tab]').filter({hasText:'pDemo restored'})).toHaveCount(1);
});

test('review a batch, remove individual files and resolve a destination conflict',async({page})=>{
  await page.getByLabel('Import ZIP or folder').click();
  const dialog=page.getByRole('dialog',{name:'Import project files'});
  const input=dialog.locator('input[type=file]').first();
  const files=['one.fa','two.fa'].map(name=>({name,mimeType:'text/plain',buffer:Buffer.from('>'+name+'\nACGTACGT\n')}));
  await input.setInputFiles(files);
  const preview=dialog.getByRole('list',{name:'Selected files'});
  await expect(preview.getByRole('listitem')).toHaveCount(2);
  await preview.getByLabel('Remove one.fa from import').click();
  await expect(preview).not.toContainText('one.fa');
  await expect(dialog.getByRole('button',{name:'Import 1 record'})).toBeEnabled();
  await preview.getByLabel('Remove two.fa from import').click();
  await expect(dialog.getByRole('button',{name:'Import 0 records'})).toBeDisabled();
  await input.setInputFiles(files);
  await preview.getByLabel('Remove one.fa from import').click();
  await dialog.getByLabel('New folder').fill('Example project');
  const submit=dialog.getByRole('button',{name:'Import 1 record'});
  await expect(submit).toBeDisabled();
  await dialog.getByRole('button',{name:'Use Example project 2'}).click();
  await submit.click();
  await expect(page.locator('[data-file-id]').filter({hasText:'two.fa'})).toHaveCount(1);
  await expect(page.locator('[data-file-id]').filter({hasText:'one.fa'})).toHaveCount(0);
});

test('crowded GenBank primer features start hidden and remain individually available',async({page})=>{
  const annotations=Array.from({length:6},(_,i)=>
    '     '+(i===0?'misc_feature':i===1?'primer_bind':'primer').padEnd(16)+'1..18\n                     /label="Archive'+i+'"\n                     /ApEinfo_fwdcolor="#ffffaa"').join('\n');
  const data='LOCUS       Example 20 bp ds-DNA circular SYN\nFEATURES             Location/Qualifiers\n'+annotations+'\nORIGIN\n        1 acgtacgtac gtacgtacgt\n//\n';
  await drop(page,'[aria-label="Import ZIP or folder"]','demo.gb',Buffer.from(data).toString('base64'));
  const dialog=page.getByRole('dialog');
  await expect(dialog.getByLabel('Selected files')).toContainText('5 primer annotations initially hidden');
  await dialog.getByRole('button',{name:'Import 1 record'}).click();
  await page.locator('[data-file-id]').getByText('Example',{exact:true}).click();
  const bars=page.locator('[data-line] button').filter({hasText:/Archive/});
  await expect(bars).toHaveCount(1);
  await expect(bars).toHaveText('Archive0');
  await expect(bars).toHaveCSS('color','rgb(16, 22, 20)');
  await page.getByText('5 primer annotations hidden').click();
  await expect(bars).toHaveCount(6);
  await page.getByRole('button',{name:'Annotations',exact:true}).click();
  await page.getByLabel('Find annotation').fill('Archive');
  await page.getByText('Hide matches').click();
  await expect(bars).toHaveCount(0);
  await page.getByLabel('Show Archive1').check();
  await expect(bars).toHaveCount(1);
  await page.getByText('Show matches').click();
  await expect(bars).toHaveCount(6);
});

test('GenBank records with stored primer letters open on the primer track and in the panel',async({page})=>{
  const entries=Array.from({length:5},(_,i)=>
    '     primer          1..8\n                     /label="Saved'+i+'"\n                     /note="sequence: ACGTACGT"').join('\n');
  const text='LOCUS       Example 20 bp ds-DNA circular SYN\nFEATURES             Location/Qualifiers\n'+entries+'\nORIGIN\n        1 acgtacgtac gtacgtacgt\n//\n';
  await drop(page,'[aria-label="Import ZIP or folder"]','primers.gb',Buffer.from(text).toString('base64'));
  const dialog=page.getByRole('dialog');
  await expect(dialog.getByLabel('Selected files')).toContainText('5 attached primers');
  await dialog.getByRole('button',{name:'Import 1 record'}).click();
  await page.locator('[data-file-id]').getByText('Example',{exact:true}).click();
  const arrows=page.locator('[data-line] [data-primer-id]');
  await expect(arrows).toHaveCount(2);
  await page.getByText(/3 more primers/).click();
  await expect(arrows).toHaveCount(5);
  await page.getByRole('button',{name:'Primers',exact:true}).click();
  await expect(page.locator('tr[data-attached-primer]')).toHaveCount(5);
  await page.getByRole('button',{name:'Saved0',exact:true}).click();
  await expect(page.locator('[data-seq-editor]')).toHaveValue('ACGTACGT');
  await page.getByRole('button',{name:'Annotations',exact:true}).click();
  await expect(page.getByText(/No annotations yet/)).toBeVisible();
});
