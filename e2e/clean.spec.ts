import {expect,test} from '@playwright/test';

test.beforeEach(async ({page})=>{
  await page.goto('/');
  await page.locator('[data-record-tab]').first().waitFor();
});

test('one Create menu, no selection toolbar, and selection-specific commands',async ({page})=>{
  const create=page.getByRole('button',{name:'Create',exact:true});
  await create.click();
  const menu=page.getByRole('menu',{name:'Create',exact:true});
  await expect(menu.getByRole('menuitem')).toHaveText(['Annotation','Primer›','Translation›','New AA sequence›','New DNA','New RNA›','New part']);
  await expect(menu.getByRole('menuitem',{name:'Annotation'})).toBeDisabled();
  await page.keyboard.press('Escape');
  await page.getByRole('button',{name:/^AmpR, M1,/}).first().click();
  await expect(page.getByRole('button',{name:/^Copy$|^Copy reverse complement$|^Annotate$/})).toHaveCount(0);
  await create.click();
  await menu.getByRole('menuitem',{name:'Translation',exact:true}).hover();
  await page.getByRole('menuitem',{name:'Reverse',exact:true}).click();
  await expect(page.getByRole('combobox',{name:'Type',exact:true})).toHaveValue('CDS');
  await expect(page.getByRole('combobox',{name:'Strand',exact:true})).toHaveValue('-1');
  await page.getByText('Cancel',{exact:true}).click();
  await create.click();
  await menu.getByRole('menuitem',{name:'New RNA'}).click();
  await page.getByRole('menuitem',{name:'From selection'}).click();
  await expect(page.getByLabel('Bases (optional)')).toHaveValue('AUG');
});

test('detach leaves a shared primer available and a second document intact',async ({page})=>{
  const record=page.locator('[data-record-tab]').first();
  await page.locator('[data-line]').getByRole('button',{name:'lac promoter',exact:true}).first().click();
  await page.getByRole('button',{name:'Create',exact:true}).click();
  await page.getByRole('menu',{name:'Create'}).getByRole('menuitem',{name:'Primer'}).click();
  await page.getByRole('menuitem',{name:'Forward',exact:true}).click();
  await page.getByLabel('Name',{exact:true}).fill('Shared');
  await page.getByLabel('Save to repository').check();
  await page.getByLabel('Overhang',{exact:true}).fill('3');
  await page.getByRole('button',{name:'Add',exact:true}).click();
  await record.click({button:'right'});
  await page.getByRole('menuitem',{name:'Duplicate',exact:true}).click();
  const hit=page.locator('[data-primer-id]').filter({hasText:'Shared'});
  await expect(hit.locator('[data-pairing=tail]')).toHaveCount(3);
  await hit.first().click({button:'right'});
  await page.getByRole('menuitem',{name:'Detach primer'}).click();
  await expect(hit).toHaveCount(0);
  await page.getByRole('button',{name:'Primers',exact:true}).click();
  await page.getByRole('tab',{name:'Repository'}).click();
  await expect(page.getByLabel('Name of Shared')).toBeVisible();
  await record.getByText('pDemo',{exact:true}).click();
  await expect(hit.first()).toBeVisible();
});

test('inactive tab, close, reopen, Insert and automatic local recovery',async ({page})=>{
  await page.keyboard.press('Control+Shift+n');
  await page.getByLabel('Entry title').fill('Field notes');
  await expect(page.getByLabel('Section date')).toHaveCount(1);
  await expect(page.getByText('Add table')).toHaveCount(0);
  await page.getByLabel('Entry text').fill('Keep this');
  await page.locator('[data-record-tab]').first().click({button:'right'});
  await page.getByRole('menuitem',{name:'Duplicate',exact:true}).click();
  await expect(page.locator('[data-record-tab]').getByText('pDemo copy')).toBeVisible();
  await page.getByLabel('Close Field notes').click();
  await page.getByRole('complementary').getByText('Field notes').click();
  await expect(page.getByLabel('Entry text')).toHaveText('Keep this');
  await expect(page.getByText('Saved locally',{exact:true})).toBeVisible();
  await page.reload();
  await page.locator('[data-record-tab]').getByText('Field notes').click();
  await expect(page.getByLabel('Entry text')).toHaveText('Keep this');
});

test('folder autosave, real files, move, reopen and outside edit conflict',async ({page})=>{
  // Use a real Chromium filesystem directory with only the OS picker substituted.
  await page.evaluate(()=>{
    Object.defineProperty(window,'showDirectoryPicker',{value:()=>navigator.storage.getDirectory()});
  });
  const folder=page.getByLabel('Set project folder');
  await folder.click();
  await expect(page.getByText('Saved',{exact:true})).toBeVisible();
  await page.keyboard.press('Control+Shift+n');
  await page.getByLabel('Entry title').fill('Notebook');
  await page.getByLabel('Entry text').fill('Initial text');
  await expect(page.getByText('Saved',{exact:true})).toBeVisible();
  const read=()=>page.evaluate(async()=>{
    const root=await navigator.storage.getDirectory();
    const dir=await root.getDirectoryHandle('Example project');
    return (await (await dir.getFileHandle('Notebook.ligatenote')).getFile()).text();
  });
  expect(await read()).toContain('Initial text');
  await page.getByLabel('New folder',{exact:true}).click();
  await page.locator('[draggable=true]').filter({hasText:'Notebook'}).first().dragTo(page.getByText('New folder',{exact:true}));
  await expect(page.getByText('Saved',{exact:true})).toBeVisible();
  const moved=()=>page.evaluate(async()=>{
    const root=await navigator.storage.getDirectory();
    const dir=await root.getDirectoryHandle('New folder');
    return (await (await dir.getFileHandle('Notebook.ligatenote')).getFile()).text();
  });
  expect(await moved()).toContain('Initial text');
  await expect(read()).rejects.toThrow();
  page.once('dialog',d=>d.accept());
  await folder.click();
  await page.locator('[data-record-tab]').getByText('Notebook').click();
  await expect(page.getByLabel('Entry text')).toHaveText('Initial text');
  await page.evaluate(async()=>{
    const dir=await (await navigator.storage.getDirectory()).getDirectoryHandle('New folder');
    const stream=await (await dir.getFileHandle('Notebook.ligatenote')).createWritable();
    await stream.write('Outside edit');await stream.close();
  });
  await page.getByLabel('Entry text').fill('Concurrent edit');
  await expect(page.getByRole('alert')).toContainText('changed outside Ligate');
  expect(await moved()).toBe('Outside edit');
});

test('internal difference and off-record ends render on opposite strands',async({page})=>{
  const seq='TTTACACTTTATGCTTCCGGCTCGTATGTTGTGTGGAATTGTGAGCGGATAACAATTTCACACAGGA';
  const rev=[...seq].reverse().map(b=>({A:'T',G:'C',C:'G',T:'A'}[b])).join('');
  const primers=[
    {id:'a',name:'Left',sequence:'AAA'+seq.slice(0,24)},
    {id:'b',name:'Right',sequence:'CCC'+rev.slice(0,24)},
    {id:'c',name:'Middle',sequence:seq.slice(0,10)+'C'+seq.slice(11,38)},
  ];
  const data={kind:'dna',id:'demo',topology:'linear',name:'Check',seq,primers,history:[],features:[]};
  await page.locator('input[type=file]').first().setInputFiles({name:'Check.ligate',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(data))});
  for(const key of ['a','b']){
    const g=page.locator('[data-primer-id="'+key+'"]');
    await expect(g.locator('[data-pairing=tail]')).toHaveText(key==='a'?'aaa':'ccc');
    await expect(g.locator('polyline')).toBeVisible();
  }
  const middle=page.locator('[data-primer-id=c]');
  await expect(middle.locator('[data-pairing=mismatch]')).toHaveText('c');
  await expect(middle.locator('[data-pairing=paired]')).toHaveCount(37);
  await page.getByRole('button',{name:'Linear map',exact:true}).click();
  await page.locator('[data-attached-primer=b] path').click({button:'right',force:true});
  await page.getByRole('menuitem',{name:'Detach primer'}).click();
  await expect(page.locator('[data-attached-primer=b]')).toHaveCount(0);
});
