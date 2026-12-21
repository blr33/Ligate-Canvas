import { expect, test } from '@playwright/test';

test.beforeEach(async ({page}) => {
  await page.goto('/');
  await expect(page.locator('[data-seq-editor]')).toBeAttached();
});

test('click, copy, right-click, double-click and full translation label', async ({page,context}) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  const box = page.locator('[data-seq-editor]');
  const first = page.getByRole('button',{name:/^AmpR, M1, bases /}).first();
  await first.click();
  await expect(box).toHaveValue('ATG');
  await expect(box).toBeFocused();
  await page.keyboard.press('ControlOrMeta+C');
  expect(await page.evaluate(()=>navigator.clipboard.readText())).toBe('ATG');
  await expect(page.getByText('Copied to clipboard: ATG')).toBeVisible();
  await page.getByRole('button',{name:/^AmpR, S2, bases /}).first().click({button:'right'});
  await expect(box).toHaveValue('AGT');
  await page.getByRole('menuitem',{name:/^Copy (Ctrl|⌘)/}).click();
  await expect.poll(()=>page.evaluate(()=>navigator.clipboard.readText())).toBe('AGT');
  await first.dblclick();
  await expect(box).toHaveValue(/^.{420}$/);
  await first.click();
  await page.getByRole('button',{name:'Select full translation of AmpR',exact:true}).first().click();
  await expect(box).toHaveValue(/^.{420}$/);
});

test('both pieces of a wrapped residue select the same complete codon', async ({page}) => {
  // Force a width where the line break falls inside a codon.
  await page.setViewportSize({width:1190,height:780});
  const residues = page.locator('button[aria-label^="AmpR, "]');
  const labels = await residues.evaluateAll(nodes=>nodes.map(n=>n.getAttribute('aria-label')));
  const i = labels.findIndex((name,index)=>index>0 && name===labels[index-1]);
  expect(i).toBeGreaterThan(0);
  const editor = page.locator('[data-seq-editor]');
  await residues.nth(i-1).click();
  const bases = await editor.inputValue();
  expect(bases).toHaveLength(3);
  await residues.nth(0).click();
  await residues.nth(i).click();
  await expect(editor).toHaveValue(bases);
});

test('forward and reverse frame letters select three underlying bases', async ({page})=>{
  await page.getByRole('menuitem',{name:'View'}).click();
  await page.getByRole('menuitem',{name:'Show All Reading Frames'}).click();
  for (const frame of ['+1','+2','+3','-1','-2','-3']) {
    const aa=page.locator(`button[aria-label^="Frame ${frame},"]`).first();
    await aa.click();
    await expect(page.locator('[data-seq-editor]')).toHaveValue(/^.{3}$/);
  }
});

test('map labels reveal a feature in split view and footer brings it back', async ({page})=>{
  await page.getByRole('button',{name:'Split',exact:true}).click();
  const map=page.getByRole('img',{name:/Circular map/});
  await map.getByText('lacZ-alpha',{exact:true}).click();
  const seq=page.locator('.seq-mono').first();
  await expect.poll(()=>seq.evaluate(el=>el.scrollTop)).toBeGreaterThan(0);
  await seq.evaluate(el=>el.scrollTop=0);
  await page.locator('footer button').first().click();
  await expect.poll(()=>seq.evaluate(el=>el.scrollTop)).toBeGreaterThan(0);
  const ring=map.locator('circle').first();
  const rect=(await ring.boundingBox())!;
  await page.mouse.move(rect.x+rect.width,rect.y+rect.height/2);
  await page.mouse.down();
  await page.mouse.move(rect.x+rect.width/2,rect.y+rect.height,{steps:8});
  await page.mouse.up();
  expect((await page.locator('[data-seq-editor]').inputValue()).length).toBeCloseTo(270,-1);
});

test('linear and circular map enzyme labels select the same interval', async ({page})=>{
  await page.getByRole('button',{name:'Plasmid',exact:true}).click();
  const label=page.locator('svg text').filter({hasText:/\(\d[\d,]*\)/}).first();
  const name=await label.textContent();
  await label.click();
  const coords=page.locator('footer button');
  await expect(coords).toHaveCount(2);
  const expected=await coords.allTextContents();
  await page.getByRole('button',{name:'Linear map',exact:true}).click();
  await page.getByRole('img',{name:/Linear map/}).getByText(name!,{exact:true}).first().click();
  await expect(coords).toHaveText(expected);
});

test('residue numbering and translation actions distinguish codon and full feature', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  const number = page.getByRole('button', { name: 'Select amino acid 2 of AmpR', exact: true });
  const residue = page.getByRole('button', { name: /^AmpR, S2, bases / }).first();
  const editor = page.locator('[data-seq-editor]');
  await number.click();
  await expect(editor).toHaveValue('AGT');
  const action = async (name: string) => {
    await residue.click({ button: 'right' });
    await page.getByRole('menuitem', { name, exact: true }).click();
  };
  const clipboard = () => page.evaluate(() => navigator.clipboard.readText());
  await action('Copy amino acids for this translation');
  await expect.poll(clipboard).toMatch(/^MS.{138}$/);
  await expect(editor).toHaveValue('AGT');
  await action('Copy bases for this translation');
  await expect.poll(clipboard).toMatch(/^ATGAGT.{414}$/);
  await action('Hide amino acid positions');
  await expect(number).toHaveCount(0);
  await action('Show amino acid positions');
  await expect(number).toBeVisible();
  await action('Select full translation');
  await expect(editor).toHaveValue(/^.{420}$/);
  await action('Create amino acid sequence…');
  const dialog = page.getByRole('dialog', { name: 'Translate' });
  await expect(dialog.locator('option:checked').first()).toHaveText('The selection, bases 61–480');
});

test('visibility options keep split panes independent and preserve selection', async ({ page }) => {
  await page.getByRole('button', { name: 'Split', exact: true }).click();
  await page.getByRole('button', { name: /^AmpR, M1, bases / }).first().click();
  await page.getByRole('button', { name: 'Visibility options' }).click();
  const panel = page.getByRole('group', { name: 'Visible tracks' });
  const toggle = (name: string) => panel.getByRole('checkbox', { name, exact: true }).click();
  await toggle('Complement');
  await expect(page.locator('[data-complement]')).toHaveCount(0);
  await toggle('Annotations');
  await expect(page.getByRole('button', { name: 'AmpR promoter', exact: true })).toHaveCount(0);
  const circular = page.getByRole('img', { name: /Circular map/ });
  await expect(circular.getByText('AmpR', { exact: true })).toBeVisible();
  await toggle('Feature labels');
  await expect(circular.getByText('AmpR', { exact: true })).toHaveCount(0);
  await toggle('Translations');
  await expect(page.locator('[title="Translation of AmpR"]')).toHaveCount(0);
  await panel.getByLabel('Split map type').selectOption('linear');
  await expect(page.getByRole('img', { name: /Linear map/ })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(panel).toHaveCount(0);
  await expect(page.locator('[data-seq-editor]')).toHaveValue('ATG');
});

test('Shift-click extends and shrinks whole-codon selections across lines', async ({ page }) => {
  const editor = page.locator('[data-seq-editor]');
  const aa = (n: number) => page.getByRole('button', { name: new RegExp('^AmpR, .'+n+', bases ') }).first();
  const shift = { modifiers: ['Shift'] as ['Shift'] };
  await aa(1).click();
  await aa(4).click(shift);
  await expect(editor).toHaveValue(/^.{12}$/);
  await aa(40).click(shift);
  await expect(editor).toHaveValue(/^.{120}$/);
  await aa(2).click(shift);
  await expect(editor).toHaveValue('ATGAGT');
  await aa(4).click();
  await aa(1).click(shift);
  await expect(editor).toHaveValue(/^.{12}$/);
  await aa(6).click(shift);
  await expect(editor).toHaveValue(/^.{9}$/);
  await page.getByRole('button', { name: /^lacZ-alpha, M1, bases / }).first().click(shift);
  await expect(editor).toHaveValue(/^.{3}$/);
});

test('primer name, arrow and feature bars share one anchored selection', async ({ page }) => {
  const editor = page.locator('[data-seq-editor]');
  const shift = { modifiers: ['Shift'] as ['Shift'] };
  const bar = (name: string) => page.locator('[data-line]').getByRole('button', {name, exact:true}).first();
  const panel = page.getByRole('button', { name: 'Primers', exact: true });
  await panel.click();
  const name = page.getByRole('button', { name: 'MCS forward', exact: true });
  await name.click();
  await expect(editor).toHaveValue(/^.{21}$/);
  await bar('AmpR').click(shift);
  await expect(editor).toHaveValue(/^.{808}$/);
  await bar('lac promoter').click(shift);
  await expect(editor).toHaveValue(/^.{88}$/);
  await bar('lacZ-alpha').click(shift);
  await expect(editor).toHaveValue(/^.{231}$/);
  await bar('AmpR').click();
  await name.click(shift);
  await expect(editor).toHaveValue(/^.{808}$/);
  await panel.click();
  const arrow = page.locator('svg [data-primer-id]').filter({hasText:'MCS forward'}).first();
  await arrow.click();
  await expect(editor).toHaveValue(/^.{21}$/);
  await bar('AmpR').click();
  await arrow.click(shift);
  await expect(editor).toHaveValue(/^.{808}$/);
  await arrow.click({button:'right'});
  await expect(editor).toHaveValue(/^.{21}$/);
  await page.getByRole('menuitem', {name:'Show primer'}).click();
  await expect(name).toBeFocused();
});

test('Shift-click works between split map labels and the annotation panel', async ({ page }) => {
  await page.getByRole('button', {name:'Split', exact:true}).click();
  const map = page.getByRole('img', { name: /Circular map/ });
  await map.getByText('AmpR', {exact:true}).click();
  await page.getByRole('button', {name:'Annotations', exact:true}).click();
  await page.getByRole('cell', {name:'lac promoter',exact:true}).click({modifiers:['Shift']});
  await expect(page.locator('[data-seq-editor]')).toHaveValue(/^.{787}$/);
  await map.getByText('ori', {exact:true}).click({modifiers:['Shift']});
  await expect(page.locator('[data-seq-editor]')).toHaveValue(/^.{720}$/);
});

test('translation markers distinguish starts, internal methionines and stops on either strand', async ({page}) => {
  await page.locator('input[type=file]').first().setInputFiles({
    name: 'markers.ligate', mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify({
      format: 'ligate.record', version: 1, kind: 'dna', id: 'markers', name: 'Markers',
      seq: 'ATGATGTAATAGTGATCACTATTACATCAT', topology: 'linear', primers: [], history: [],
      features: [
        {id:'plus', name:'Forward', type:'CDS', strand:1, start:0, end:15},
        {id:'minus', name:'Reverse', type:'CDS', strand:-1, start:15, end:30},
      ],
    })),
  });
  for (const name of ['Forward', 'Reverse']) {
    const residue = (label: string) => page.locator(`button[aria-label^="${name}, ${label},"]`);
    await expect(residue('M1')).toHaveCSS('background-color', 'rgb(255, 224, 82)');
    await expect(residue('M2')).toHaveCSS('background-color', 'rgb(255, 224, 82)');
    await expect(residue('M1')).toHaveAttribute('aria-description','Start codon · Methionine');
    await expect(residue('M2')).toHaveAttribute('aria-description','Methionine');
    for (const label of ['*3', '*4', '*5']) {
      await expect(residue(label)).toHaveText('*');
      await expect(residue(label)).toHaveAttribute('aria-description', 'Stop codon');
    }
  }
  await page.getByRole('menuitem',{name:'Sequence',exact:true}).click();
  await page.getByRole('menuitem',{name:'Translate to Protein…'}).click();
  const preview=page.locator('pre span[title="Methionine"]');
  await expect(preview.nth(1)).toHaveCSS('background-color','rgb(255, 224, 82)');
  await page.getByRole('button',{name:'Create protein'}).click();
  await expect(page.locator('span[title="Methionine"]').nth(1)).toHaveCSS('background-color','rgb(255, 224, 82)');
});
