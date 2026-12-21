import {test,expect} from '@playwright/test';

test.beforeEach(async ({page})=>{
  await page.goto('/');
  await page.locator('[data-base-ruler]').first().waitFor();
});

test('numbered ticks stay on every twentieth base at different scales',async({page})=>{
  for(const scale of [1,1.5,.8]){
    await page.getByLabel('Sequence scale').fill(String(scale));
    await expect.poll(()=>page.locator('[data-base-position]').evaluateAll(ticks=>ticks.every((tick,i)=>{
      const line=tick.closest<HTMLElement>('[data-line]')!;
      const bases=line.querySelector<HTMLElement>('[data-bases]')!;
      const box=bases.getBoundingClientRect();
      const position=Number(tick.getAttribute('data-base-position'));
      return position===(i+1)*20 && Math.abs(tick.getBoundingClientRect().x-box.left-
        (position-Number(line.dataset.line)-.5)*box.width/Number(bases.dataset.bases))<1;
    }))).toBe(true);
    await expect(page.locator('[data-base-position]')).toHaveCount(53);
  }
});

test('undo and redo toggle residue positions, keep selection and branch cleanly',async({page})=>{
  const btn=(name:string)=>page.getByRole('button',{name,exact:true});
  await expect(btn('Undo')).toBeDisabled();
  const residue=page.getByRole('button',{name:/^AmpR, S2,/}).first();
  const number=btn('Select amino acid 2 of AmpR');
  await residue.click({button:'right'});
  await page.getByRole('menuitem',{name:'Hide amino acid positions'}).click();
  await expect(number).toHaveCount(0);
  await btn('Undo').click();
  await expect(number).toBeVisible();
  await expect(page.locator('[data-seq-editor]')).toHaveValue('AGT');
  await btn('Redo').click();
  await expect(number).toHaveCount(0);
  await page.keyboard.press('Control+z');
  await expect(number).toBeVisible();
  await btn('Split').click();
  await expect(btn('Redo')).toBeDisabled();
  await btn('Undo').click();
  await expect(page.locator('.split-view')).toHaveCount(0);
});

test('translation line selects full feature, and primer card hovers and pins',async({page})=>{
  await page.locator('[data-translation-line]').first().click();
  await expect(page.locator('[data-seq-editor]')).toHaveValue(/^.{420}$/);
  await expect(page.locator("[data-selection-edge]")).toHaveCount(2);
  const primer=page.locator('[data-primer-id]').first();
  const card=page.getByRole('tooltip',{name:'Primer details'});
  await primer.hover();
  await expect(card).toContainText('MCS forward');
  await page.mouse.move(10,10);
  await expect(card).toHaveCount(0);
  await primer.click();
  await page.mouse.move(10,10);
  await expect(card).toContainText('DNA oligo');
  await card.getByRole('button').click();
  await expect(page.getByRole('button',{name:'MCS forward',exact:true})).toBeFocused();
});

test('radial selection follows rotation and pinch zoom is independent by pane',async({page})=>{
  await page.getByRole('button',{name:'Split',exact:true}).click();
  const map=page.getByRole('img',{name:/Circular map/});
  await map.getByText('AmpR',{exact:true}).click();
  const sector=map.locator('[data-radial-selection]');
  await expect(sector.locator('line')).toHaveCount(2);
  const rotation=()=>sector.evaluate(s=>s.parentElement!.getAttribute('transform'));
  const initial=await rotation();
  await map.hover();
  await page.mouse.wheel(0,100);
  await expect.poll(rotation).not.toBe(initial);
  await page.getByRole('button',{name:'Undo'}).click();
  await expect.poll(rotation).toBe(initial);
  await map.dispatchEvent('wheel',{deltaY:-30,ctrlKey:true});
  await expect(page.getByLabel('Plasmid scale')).not.toHaveValue('1');
  await expect(page.getByLabel('Sequence scale')).toHaveValue('1');
  await page.getByRole('button',{name:'Linear map',exact:true}).click();
  await page.getByLabel('Zoom in linear map').click();
  await expect(page.getByLabel('Linear map scale')).toHaveValue('1.25');
});

test('delete a translation across lines without removing its coding annotation',async({page})=>{
  const line=page.getByRole('button',{name:'Translation annotation AmpR',exact:true});
  const residue=page.getByRole('button',{name:/^AmpR, S2,/});
  const feature=page.locator('[data-line]').getByRole('button',{name:'AmpR',exact:true});
  const count=await line.count();
  expect(count).toBeGreaterThan(1);
  for(const target of [line.last(),residue.first()]){
    await target.click({button:'right'});
    await page.getByRole('menuitem',{name:'Delete translation',exact:true}).click();
    await expect(line).toHaveCount(0);
    await expect(residue).toHaveCount(0);
    await expect(feature.first()).toBeVisible();
    await page.getByRole('button',{name:'Undo',exact:true}).click();
    await expect(line).toHaveCount(count);
  }
  await page.getByRole('button',{name:'Redo',exact:true}).click();
  await expect(page.getByText('Saved locally',{exact:true})).toBeVisible();
  await page.reload();
  await expect(feature.first()).toBeVisible();
  await expect(line).toHaveCount(0);
  await page.getByRole('button',{name:'Annotations',exact:true}).click();
  await page.getByRole('button',{name:'Translations',exact:true}).click();
  await expect(page.getByRole('cell',{name:'AmpR',exact:true})).toHaveCount(0);
});

test('delete translation from the panel and restore with undo',async({page})=>{
  await page.getByRole('button',{name:'Annotations',exact:true}).click();
  await page.getByRole('button',{name:'Translations',exact:true}).click();
  const cell=page.getByRole('cell',{name:'AmpR',exact:true});
  await cell.click({button:'right'});
  await page.getByRole('menuitem',{name:'Delete translation',exact:true}).click();
  await expect(cell).toHaveCount(0);
  await page.getByRole('button',{name:'Undo',exact:true}).click();
  await expect(cell).toBeVisible();
});

test('circle becomes an arc, tracks the selected feature, then shows selectable bases',async({page})=>{
  await page.getByRole('button',{name:'Plasmid',exact:true}).click();
  const map=page.getByRole('img',{name:/Circular map/});
  await map.getByText('AmpR',{exact:true}).click();
  const scale=page.getByLabel('Plasmid scale');
  await scale.fill('2');
  await expect(page.locator('[data-arc-map]')).toBeVisible();
  await expect(map.locator('[data-radial-selection]')).toBeVisible();
  await expect(map.locator('[data-arc-base]')).toHaveCount(0);
  await map.getByText('AmpR',{exact:true}).click();
  await scale.fill('4');
  await map.locator('[data-arc-base="270"]').click({position:{x:4,y:12}});
  await expect(map.locator('[data-map-caret="269"]')).toBeVisible();
  await page.keyboard.press('ArrowRight');
  await expect(map.locator('[data-map-caret="270"]')).toBeVisible();
  await page.keyboard.press('ArrowLeft');
  await expect(page.locator('footer')).toContainText('270');
  await page.getByLabel('Fit map').click();
  await expect(page.locator('[data-arc-map]')).toHaveCount(0);
  await map.locator('circle').first().evaluate(el=>el.dispatchEvent(new MouseEvent('click',{bubbles:true})));
  await scale.fill('4');
  await expect(map.locator('[data-arc-base="1078"]')).toBeVisible();
  await expect(map.locator('[data-arc-base="1"]')).toBeVisible();
  const first=()=>map.locator('[data-arc-base]').first().getAttribute('data-arc-base');
  const before=await first();
  await map.hover();
  await page.mouse.wheel(0,190);
  await expect.poll(first).not.toBe(before);
  await expect(map.locator('[data-arc-base="10"]')).toBeVisible();
  await page.getByRole('button',{name:'Undo',exact:true}).click();
  await expect.poll(first).toBe(before);
});

test('drag selection stays inside its row and clears to a clean caret',async({page})=>{
  const box=(await page.locator('[data-bases]').first().boundingBox())!;
  const x=box.x+90, y=box.y+box.height/2;
  await page.mouse.move(x,y);
  await page.mouse.down();
  await page.mouse.move(x+110,y,{steps:6});
  await page.mouse.up();
  const edges=page.locator('[data-selection-edge]');
  await expect(edges).toHaveCount(2);
  expect(await edges.evaluateAll(els=>els.every(el=>{
    const top=el.closest('[data-line]')!.getBoundingClientRect().top;
    return Array.from(el.children).every(child=>child.getBoundingClientRect().top>=top);
  }))).toBe(true);
  await page.mouse.click(x,y);
  await expect(page.locator('[data-selection-fill]')).toHaveCount(0);
  await expect(page.locator('.seq-caret')).toHaveCount(1);
});

test('feature and cut labels share aligned rows before and after rotating the map',async({page})=>{
  await page.getByRole('button',{name:'Plasmid',exact:true}).click();
  const map=page.getByRole('img',{name:/Circular map/});
  const mcs=map.getByText('MCS',{exact:true});
  await expect(mcs).toBeVisible();
  for(const deltaY of [0,395]){
    if(deltaY){
      const before=await mcs.getAttribute('y');
      await map.dispatchEvent('wheel',{deltaY});
      await expect(mcs).not.toHaveAttribute('y',before!);
    }
    for(const side of ['left','right']){
      const rows=await map.locator('[data-map-label='+side+'] text').evaluateAll(els=>
        els.map(el=>({x:el.getAttribute('x'),y:Number(el.getAttribute('y'))})).sort((a,b)=>a.y-b.y));
      expect(new Set(rows.map(r=>r.x)).size).toBe(1);
      for(let i=1;i<rows.length;i++)expect(rows[i]!.y-rows[i-1]!.y).toBeGreaterThanOrEqual(17.99);
    }
  }
});
