import {test,expect} from '@playwright/test';

test.beforeEach(async({page})=>{
  await page.goto('/');
  await expect(page.locator('[data-seq-editor]')).toBeAttached();
});

test('linear zoom keeps the same vertical layout and scrolls the caret into view',async({page})=>{
  await page.getByRole('button',{name:'Linear map',exact:true}).click();
  const map=page.getByRole('img',{name:/Linear map of/});
  const before=await map.boundingBox();
  await page.getByLabel('Linear map scale').fill('6');
  await expect(map.locator('[data-linear-base]').first()).toBeAttached();
  const after=await map.boundingBox();
  expect(after!.height).toBe(before!.height);
  expect(after!.y).toBe(before!.y);
  const letter=map.locator('[data-linear-base="540"]');
  await letter.click({position:{x:4,y:10}});
  await expect(map.locator('[data-map-caret="539"]')).toBeVisible();
  await page.keyboard.press('ArrowLeft');
  await expect(map.locator('[data-map-caret="538"]')).toBeVisible();
  await page.keyboard.press('Shift+ArrowRight');
  await expect(page.locator('footer')).toContainText('Length');
  for(let i=0;i<42;i++)await page.keyboard.press('ArrowRight');
  await expect(map.locator('[data-map-caret="580"]')).toBeInViewport();
});

test('arc cursor crosses the origin without selecting a base',async({page})=>{
  await page.getByRole('button',{name:'Plasmid',exact:true}).click();
  await page.getByLabel('Plasmid scale').fill('4');
  await page.locator('[data-arc-base="1"]').click({position:{x:3,y:10}});
  await page.keyboard.press('ArrowLeft');
  await expect(page.locator('[data-map-caret="1077"]')).toBeVisible();
  await page.keyboard.press('ArrowRight');
  await expect(page.locator('[data-map-caret="0"]')).toBeVisible();
});

test('annotation editing validates and saves strand, type and boundaries, with manual save',async({page})=>{
  await page.getByLabel('Settings',{exact:true}).first().click();
  const before=await page.evaluate(()=>localStorage.getItem('ligate.recovery.v1'));
  await page.getByLabel('Save interval').selectOption('5000');
  await page.getByLabel('Autosave',{exact:true}).uncheck();
  await page.getByLabel('Close settings').click();
  await page.getByRole('button',{name:'Annotations',exact:true}).click();
  await page.getByLabel('Edit AmpR',{exact:true}).click();
  const dialog=page.getByRole('dialog');
  await dialog.getByLabel('Name').fill('Changed');
  await dialog.getByLabel('Type').fill('promoter');
  await dialog.getByLabel('Start').fill('0');
  await expect(dialog.getByText('Save annotation')).toBeDisabled();
  await dialog.getByLabel('Start').fill('10');
  await dialog.getByLabel('End').fill('30');
  await dialog.getByLabel('Direction').selectOption('-1');
  await dialog.getByText('Save annotation').click();
  const row=page.getByRole('row').filter({hasText:'Changed'});
  await expect(row).toContainText('10–30 ←');
  await expect(row).toContainText('promoter');
  await expect(page.getByText('Unsaved',{exact:true})).toBeVisible();
  await page.waitForTimeout(650);
  expect(await page.evaluate(()=>localStorage.getItem('ligate.recovery.v1'))).toBe(before);
  await page.keyboard.press('Control+s');
  await expect(page.getByText('Saved locally',{exact:true})).toBeVisible();
  await page.reload();
  await page.getByRole('button',{name:'Settings',exact:true}).click();
  await expect(page.getByLabel('Autosave',{exact:true})).not.toBeChecked();
  await expect(page.getByLabel('Save interval')).toHaveValue('5000');
  await page.getByLabel('Autosave',{exact:true}).check();
  await page.getByLabel('Save interval').selectOption('500');
  await page.getByLabel('Close settings').click();
  await page.getByRole('button',{name:'Annotations',exact:true}).click();
  await page.getByLabel('Edit Changed').click();
  await dialog.getByLabel('Name').fill('Automatic');
  await dialog.getByText('Save annotation').click();
  await expect.poll(()=>page.evaluate(()=>localStorage.getItem('ligate.recovery.v1'))).toContain('Automatic');
  await page.getByRole('button',{name:'Undo',exact:true}).click();
  await expect(row).toBeVisible();
});

test('primer table groups checked rows and confirms detach all',async({page})=>{
  await page.getByRole('button',{name:'Primers',exact:true}).click();
  const select=page.getByRole('checkbox',{name:/Select primer /});
  await select.nth(0).check();
  await select.nth(1).check();
  await page.getByLabel('Bulk Actions').selectOption('pair');
  await page.getByRole('tab',{name:'Pairs',exact:true}).click();
  await expect(select).toHaveCount(2);
  await page.getByText('Detach all primers').click();
  await page.getByRole('dialog').getByText('Detach',{exact:true}).click();
  await page.getByRole('tab',{name:'Primers'}).click();
  await expect(select).toHaveCount(0);
  await page.getByRole('button',{name:'Undo',exact:true}).click();
  await expect(select.first()).toBeVisible();
});

test('adjacent annotations share a lane and only overlaps move down',async({page})=>{
  const features=[[1,12],[12,26],[8,16]].map(([start,end],i)=>({
    id:'region'+i,name:'Region '+i,type:'misc_feature',start,end,strand:1
  }));
  const data={kind:'dna',id:'layout',topology:'linear',name:'Lanes',seq:'A'.repeat(80),primers:[],history:[],features};
  await page.locator('input[type=file]').first().setInputFiles({name:'Lanes.ligate',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(data))});
  const y=async(i:number)=>(await page.getByRole('button',{name:'Region '+i,exact:true}).boundingBox())!.y;
  expect(await y(0)).toBe(await y(1));
  expect(await y(2)).toBeGreaterThan(await y(0));
  await page.getByRole('button',{name:'Linear map',exact:true}).click();
  const linear=async(i:number)=>(await page.getByText('Region '+i,{exact:true}).boundingBox())!.y;
  expect(await linear(0)).toBe(await linear(1));
  expect(await linear(2)).toBeGreaterThan(await linear(0));
});

test('cursor menu confirms insertion, re-indexing, and inserting a DNA file',async({page})=>{
  const bases=page.locator('[data-line] [data-bases]').first();
  const menu=async(name:string)=>{
    const box=(await bases.boundingBox())!;
    const count=Number(await bases.getAttribute('data-bases'));
    await page.mouse.click(box.x+5*box.width/count,box.y+box.height/2,{button:'right'});
    await page.getByRole('menuitem',{name,exact:true}).click();
  };
  const editor=page.locator('[data-seq-editor]');
  const read=async()=>{
    await editor.focus();
    await page.keyboard.press('Control+a');
    const seq=await editor.inputValue();
    await page.keyboard.press('Escape');
    return seq;
  };
  const original=await read();
  await menu('Insert bases');
  await page.getByLabel('Bases to insert').fill('acgt');
  await expect(page.getByRole('dialog')).toContainText('4 bases at position 6');
  await page.keyboard.press('Enter');
  expect(await read()).toBe(original.slice(0,5)+'ACGT'+original.slice(5));
  for(let i=0;i<3 && (await page.locator('footer').innerText()).includes('1,082');i++){
    await page.getByRole('button',{name:'Undo',exact:true}).click();
  }
  await expect(page.locator('footer')).toContainText('1,078');
  await menu('Re-index');
  await page.getByLabel('New location').fill('3');
  await page.getByRole('button',{name:'Re-index',exact:true}).click();
  expect(await read()).toBe(original.slice(3)+original.slice(0,3));
  await menu('Insert part');
  await page.getByRole('dialog').locator('input[type=file]').setInputFiles({name:'Test.fa',mimeType:'text/plain',buffer:Buffer.from('>Test\nACGTACGTACGT')});
  await page.getByRole('button',{name:'Insert part',exact:true}).click();
  expect((await read()).slice(5,17)).toBe('ACGTACGTACGT');
});

test('book opens scoped repositories with distinct CSV files',async({page})=>{
  await page.evaluate(()=>Object.defineProperty(window,'showDirectoryPicker',{value:()=>navigator.storage.getDirectory()})&&true);
  await page.getByLabel('Set project folder').click();
  await expect(page.getByText('Saved',{exact:true})).toBeVisible();
  await page.getByRole('button',{name:'Primer repository',exact:true}).click();
  const scope=page.getByLabel('Primer repository scope');
  async function add(name:string){
    await page.getByLabel('New primer name').fill(name);
    await page.getByLabel('New primer sequence').fill('ACGTACGTACGT');
    await page.getByRole('button',{name:'add',exact:true}).click();
    await expect(page.getByText('Saved',{exact:true})).toBeVisible();
  }
  await add('Global test');
  await scope.selectOption({index:1});
  await expect(page.getByLabel('Name of Global test')).toHaveCount(0);
  await add('Project test');
  await expect(page.getByText(/Example project\/Primers.csv/)).toBeVisible();
  const csv=await page.evaluate(async()=>{
    const root=await navigator.storage.getDirectory();
    const project=await root.getDirectoryHandle('Example project');
    return Promise.all([root,project].map(async dir=>(await (await dir.getFileHandle('Primers.csv')).getFile()).text()));
  });
  expect(csv[0]).toContain('Global test');
  expect(csv[1]).toContain('Project test');
  await scope.selectOption({index:0});
  await expect(page.getByLabel('Name of Global test')).toBeVisible();
});

test('search exposes scope and separates files, features and short base matches',async({page})=>{
  await page.getByRole('button',{name:'Search',exact:true}).click();
  const panel=page.getByRole('complementary',{name:'Search'});
  await panel.getByRole('button',{name:'Search in All files'}).click();
  await panel.getByRole('button',{name:/^Current file/}).click();
  const input=panel.getByLabel('Search everything');
  await input.fill('lac');
  await panel.getByText('Files',{exact:true}).click();
  await expect(panel.getByText(/Nothing matches/)).toBeVisible();
  await panel.getByText('Features',{exact:true}).click();
  await expect(panel.getByText(/lac promoter, promoter/)).toBeVisible();
  await panel.getByRole('button',{name:'Search in pDemo'}).click();
  await panel.getByRole('button',{name:'Example project',exact:true}).click();
  await expect(input).toHaveValue('lac');
  await panel.getByText('Bases',{exact:true}).click();
  await input.fill('GAATTC');
  await expect(panel.getByText(/forward strand, bases/).first()).toBeVisible();
});

test('Option shortcuts copy, cut, paste and focus search without bypassing edit confirmation',async({page,context})=>{
  await context.grantPermissions(['clipboard-read','clipboard-write']);
  const codon=page.getByRole('button',{name:/^AmpR, M1, bases /}).first();
  await codon.click();
  await page.keyboard.press('Alt+c');
  await expect(page.getByText('Copied to clipboard: ATG')).toBeVisible();
  expect(await page.evaluate(()=>navigator.clipboard.readText())).toBe('ATG');
  await page.keyboard.press('Alt+x');
  await expect(page.getByRole('dialog',{name:/Cut bases/})).toBeVisible();
  await page.keyboard.press('Escape');
  await codon.click();
  await page.keyboard.press('Alt+v');
  await expect(page.getByRole('dialog',{name:/Replace bases/})).toBeVisible();
  await page.keyboard.press('Escape');
  await page.keyboard.press('Alt+f');
  await expect(page.getByLabel('Search everything')).toBeFocused();
});

test('linear overview and base view keep arrow-key focus at both edges',async({page})=>{
  await page.getByRole('button',{name:'Linear map',exact:true}).click();
  const map=page.getByRole('img',{name:/Linear map of/});
  await map.locator('[data-linear-backbone]').click();
  await expect(map).toBeFocused();
  const initial=Number(await map.locator('[data-map-caret]').getAttribute('data-map-caret'));
  await page.keyboard.press('ArrowRight');
  await expect(map.locator('[data-map-caret]')).toHaveAttribute('data-map-caret',String(initial+1));
  await page.getByLabel('Linear map scale').fill('6');
  await map.locator('[data-linear-base="540"]').click({position:{x:3,y:10}});
  await expect(map).toBeFocused();
  for(let i=0;i<36;i++)await page.keyboard.press('ArrowLeft');
  await expect(map.locator('[data-map-caret="503"]')).toBeInViewport();
  await page.keyboard.press('Shift+ArrowRight');
  await expect(map.locator('[data-map-caret]')).toHaveCount(0);
  await page.keyboard.press('ArrowRight');
  await expect(map.locator('[data-map-caret="504"]')).toBeInViewport();
  await expect(map).toBeFocused();
});

test('search tree narrows to a single file and keeps the query',async({page})=>{
  await page.keyboard.press('Control+Shift+n');
  await page.getByLabel('Entry title').fill('Workspace note');
  await page.getByRole('button',{name:'Search',exact:true}).click();
  const panel=page.getByRole('complementary',{name:'Search'});
  const scope=panel.getByRole('button',{name:/^Search in /});
  await expect(scope).toContainText('2 files');
  await panel.getByLabel('Search everything').fill('Workspace note');
  await scope.click();
  const tree=panel.getByRole('group',{name:'Search locations'});
  await tree.getByLabel('Collapse Example project').click();
  await expect(tree.getByText('pDemo',{exact:true})).toBeHidden();
  await tree.getByLabel('Expand Example project').click();
  await tree.getByRole('button',{name:'pDemo',exact:true}).click();
  await expect(scope).toContainText('1 file');
  await expect(panel.getByText(/Nothing matches/)).toBeVisible();
  await scope.click();
  await page.keyboard.press('Escape');
  await expect(scope).toHaveAttribute('aria-expanded','false');
  await scope.click();
  await tree.getByRole('button',{name:'All files'}).click();
  await expect(panel.getByRole('heading',{name:/Workspace note/})).toBeVisible();
});
