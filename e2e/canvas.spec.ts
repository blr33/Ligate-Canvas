import { expect, test } from '@playwright/test';

test('the split overview and sequence share feature selection', async ({ page }) => {
  await page.setViewportSize({width: 1440, height: 900});
  await page.goto('/');
  await page.getByRole('button', {name: 'Split', exact: true}).click();
  const feature = page.getByRole('button', {name: 'Select feature AmpR', exact: true});
  await feature.click();
  await expect(feature).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('[data-seq-editor]')).toHaveValue(/^.{420}$/);
  await expect(page.locator('[data-radial-selection]')).toBeVisible();
  await page.getByRole('button', {name:'Primer repository', exact:true}).click();
  await expect(page.getByRole('main')).toBeHidden();
  await page.getByLabel('Close repository').click();
  await expect(feature).toHaveAttribute('aria-pressed', 'true');
});

test('notebook outline follows the text and tucks away in compact windows', async ({page}) => {
  await page.setViewportSize({width:1440, height:900});
  await page.goto('/');
  await page.locator('[data-seq-editor]').waitFor({state:'attached'});
  await page.keyboard.press('Control+Shift+n');
  await page.getByLabel('Entry text').fill('Observations');
  const outline = page.getByRole('navigation', {name:'Entry outline'});
  await outline.getByText('Observations').click();
  await page.setViewportSize({width:820,height:640});
  await expect(outline).toBeHidden();
  await expect(page.getByLabel('Entry text')).toHaveText('Observations');
});
