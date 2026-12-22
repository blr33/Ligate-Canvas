import {test,expect,type Page} from '@playwright/test';

// Same circular fixture used in enzymes.test.ts.
const ring='TTCAAAAAAAAAGAA';
async function openRing(page:Page,seq:string){
  await page.goto('/');
  await page.locator('[data-record-tab]').first().waitFor();
  const data={kind:'dna',id:'ring',name:'Ring',topology:'circular',seq,primers:[],history:[],features:[]};
  await page.locator('input[type=file]').first().setInputFiles({
    name:'Ring.ligate',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(data)),
  });
  await expect(page.locator('[data-record-tab]').filter({hasText:'Ring'})).toBeVisible();
}

test('a circular site selects both ends of the same row',async({page})=>{
  await openRing(page,ring);
  await page.getByRole('button',{name:'Enzymes',exact:true}).click();
  await page.getByRole('row').filter({hasText:'EcoRI'}).getByRole('button').first().click();
  await expect(page.locator('[data-seq-editor]')).toHaveValue(ring.slice(-3)+ring.slice(0,3));
  await expect(page.locator('[data-selection-fill]')).toHaveCount(2);
  await expect(page.locator('[data-selection-edge]')).toHaveCount(2);
  await expect(page.locator('footer button').last()).toContainText(/End\s*3\b/i);
  await page.getByRole('button',{name:'Linear map',exact:true}).click();
  await expect(page.locator('[data-linear-selection]')).toHaveCount(2);
});

test('sequence labels follow the unique cutters setting',async({page})=>{
  await openRing(page,ring.repeat(2));
  const labels=page.locator('[data-bases] [title*="EcoRI"]');
  await expect(labels).toHaveCount(0);
  await page.getByRole('button',{name:'Settings',exact:true}).click();
  await page.getByRole('dialog').getByRole('button',{name:'Maps',exact:true}).click();
  await page.getByLabel('Unique cutters only').uncheck();
  await page.getByLabel('Close settings').click();
  await expect(labels).toHaveCount(2);
});
