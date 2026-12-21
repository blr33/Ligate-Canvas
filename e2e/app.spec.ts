import { expect, test } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

test.beforeEach(async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.goto('/');
  // The app opens on the sequence map.
  await expect(page.locator('.seq-mono').first()).toBeVisible();
  expect(errors).toEqual([]);
});

test('opens the example plasmid and draws its map', async ({ page }) => {
  await page.getByRole('button', { name: 'Plasmid' }).click();
  const map = page.getByRole('img', { name: /Circular map/ });
  await expect(map.getByText('1,078 bp', { exact: true })).toBeVisible();
  await expect(map.getByText('AmpR', { exact: true })).toBeVisible();
});

test('switches between the panels beside the sequence', async ({ page }) => {
  await page.getByRole('button', { name: 'Enzymes', exact: true }).click();
  await expect(page.getByRole('cell', { name: 'EcoRI' })).toBeVisible();

  await page.getByRole('button', { name: 'Annotations', exact: true }).click();
  await expect(page.getByRole('cell', { name: 'lac promoter' })).toBeVisible();

  await page.getByRole('button', { name: 'Primers', exact: true }).click();
  await expect(page.getByRole('cell', { name: 'M13 forward' })).toBeVisible();

  await page.getByRole('button', { name: 'History', exact: true }).click();
  await expect(page.getByText(/Example plasmid generated/)).toBeVisible();
});

test('shows every menu, with unbuilt commands greyed out', async ({ page }) => {
  await page.getByRole('menuitem', { name: 'Actions' }).click();
  await expect(page.getByRole('menuitem', { name: 'Restriction Cloning…' })).toBeEnabled();
  await expect(page.getByRole('menuitem', { name: 'Golden Gate Assembly…' })).toBeEnabled();
});

test('finds a command in the palette and runs it', async ({ page }) => {
  await page.getByRole('button', { name: 'Search commands' }).click();
  await page.getByPlaceholder('Search commands').fill('sequence');
  await page.getByRole('button', { name: /View › Sequence Map/ }).click();
  await expect(page.getByText('AmpR promoter').first()).toBeVisible();
  await expect(page.locator('.seq-mono').first()).toContainText('CGCGGAACCCC');
});

test('selecting a feature updates the status bar', async ({ page }) => {
  await page.getByRole('button', { name: 'Annotations', exact: true }).click();
  await page.getByRole('cell', { name: 'lac promoter' }).click();
  const footer = page.locator('footer');
  await expect(footer).toContainText('Start');
  await expect(footer).toContainText('Melting temp');
});

test('makes the plasmid linear and back again', async ({ page }) => {
  await page.getByRole('button', { name: 'Plasmid' }).click();
  await page.getByRole('menuitem', { name: 'Sequence' }).click();
  await page.getByRole('menuitem', { name: 'Make Linear' }).click();
  await expect(page.getByRole('img', { name: /Linear plasmid pDemo|Linear map of pDemo/i }).first()).toBeVisible();

  await page.getByRole('menuitem', { name: 'Sequence' }).click();
  await page.getByRole('menuitem', { name: 'Make Circular' }).click();
  await expect(page.getByRole('img', { name: /Circular map of pDemo/i })).toBeVisible();
});

test('fills the window width and reflows when it narrows', async ({ page }) => {
  await page.getByRole('button', { name: 'Sequence map' }).click();
  const basesPerLine = async () => {
    const first = await page.locator('.seq-mono .whitespace-pre').first().textContent();
    return (first ?? '').length;
  };
  await page.setViewportSize({ width: 1600, height: 900 });
  const wide = await basesPerLine();
  await page.setViewportSize({ width: 900, height: 900 });
  await page.waitForTimeout(200);
  const narrow = await basesPerLine();
  expect(wide).toBeGreaterThan(100);
  expect(narrow).toBeLessThan(wide);
  expect(narrow).toBeGreaterThanOrEqual(30);
  // Round tens keep the base numbers easy to count.
  expect(wide % 10).toBe(0);
  expect(narrow % 10).toBe(0);
});

test('shows features as named bars under the bases', async ({ page }) => {
  await page.getByRole('button', { name: 'Sequence map' }).click();
  const bar = page.getByRole('button', { name: 'AmpR promoter' }).first();
  await expect(bar).toBeVisible();
  await bar.click();
  // Clicking a bar selects the feature it stands for.
  await expect(page.locator('footer')).toContainText('Melting temp');
});

test('designs a primer pair and shows where it binds', async ({ page }) => {
  await page.getByRole('menuitem', { name: 'Primers' }).click();
  await page.getByRole('menuitem', { name: 'Design Primers…' }).click();
  await expect(page.getByRole('cell', { name: 'Forward', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Add both primers' }).click();
  await expect(page.getByRole('cell', { name: 'pDemo_F' })).toBeVisible();
  await page.getByRole('button', { name: 'Sequence map' }).click();
  // The forward primer shows base letters with its name in the tooltip.
  await expect(page.locator('[data-primer-id]').filter({hasText:'pDemo_F'}).first()).toBeVisible();
});

test('detects common features and adds them', async ({ page }) => {
  await page.getByRole('menuitem', { name: 'Features' }).click();
  await page.getByRole('menuitem', { name: 'Detect Common Features…' }).click();
  // The example plasmid carries a lac operator inside its lac promoter.
  await expect(page.getByRole('cell', { name: 'lac operatorprotein_bind' })).toBeVisible();
  await page.getByRole('button', { name: /^Add \d+ features?$/ }).click();
  // The Features view opens on what was added.
  await expect(page.getByRole('cell', { name: 'lac operator', exact: true })).toBeVisible();
});

test('shows all six reading frames under the bases', async ({ page }) => {
  await page.getByRole('button', { name: 'Sequence map' }).click();
  await expect(page.getByText('+1', { exact: true })).toHaveCount(0);
  await page.getByRole('menuitem', { name: 'View' }).click();
  await page.getByRole('menuitem', { name: 'Show All Reading Frames' }).click();
  // Three forward frames and three reverse, labelled, on every line.
  for (const label of ['+1', '+2', '+3', '-1', '-2', '-3']) {
    await expect(page.getByText(label, { exact: true }).first()).toBeVisible();
  }
});

test('finds open reading frames and adds one as a feature', async ({ page }) => {
  await page.getByRole('menuitem', { name: 'Tools' }).click();
  await page.getByRole('menuitem', { name: 'Find Open Reading Frames…' }).click();
  const rows = page.locator('tbody tr');
  await expect(rows.first()).toBeVisible();
  await rows.first().getByRole('checkbox').check();
  await page.getByRole('button', { name: /^Add 1 as feature$/ }).click();
  await expect(page.getByRole('cell', { name: 'ORF 1' })).toBeVisible();
});

test('shows a primer with a mismatched tail', async ({ page }) => {
  // A primer carrying an EcoRI site on its 5′ end, as a cloning primer would.
  await page.getByRole('button', { name: 'Sequence map' }).click();
  await page.getByRole('menuitem', { name: 'Edit' }).click();
  await page.getByRole('menuitem', { name: 'Select All' }).click();
  await page.getByRole('menuitem', { name: 'Primers' }).click();
  await page.getByRole('menuitem', { name: 'Create Primer from Selection…' }).click();
  await page.getByLabel('Name').fill('tailed');
  const sequence = page.locator('textarea:not([data-seq-editor])');
  await sequence.fill('GAATTCTTTACACTTTATGCTTCCGGCTCGTATG');
  await page.getByRole('button', { name: 'Add', exact: true }).click();
  await page.getByRole('button', { name: 'Primers', exact: true }).click();
  // The binding site is marked with the number of mismatched tail bases.
  await expect(page.getByRole('cell', { name: /✕/ })).toBeVisible();
});

test('simulates an agarose gel', async ({ page }) => {
  await page.getByRole('menuitem', { name: 'Enzymes' }).click();
  await page.getByRole('menuitem', { name: 'Simulate Agarose Gel…' }).click();
  const gel = page.getByRole('img', { name: /Simulated agarose gel of pDemo/ });
  await expect(gel).toBeVisible();
  // A ladder lane, an uncut lane, and a lane for each enzyme that cuts.
  await expect(gel.getByText('Ladder', { exact: true })).toBeVisible();
  await expect(gel.getByText('Uncut', { exact: true })).toBeVisible();
  expect(await gel.locator('rect').count()).toBeGreaterThan(10);
});

test('aligns a sequencing read and points at the base that differs', async ({ page }) => {
  // A read over the lac promoter and the cloning site, with one base changed.
  const promoter = 'TTTACACTTTATGCTTCCGGCTCGTATGTTGTGTGGAATTGTGAGCGGATAACAATTTCACACAGGA';
  const mcs = 'GAATTCGAGCTCGGTACCCGGGGATCCTCTAGAGTCGACCTGCAGGCATGCAAGCTT';
  const read = `${promoter}${mcs.slice(0, 3)}A${mcs.slice(4)}`;

  await page.getByRole('menuitem', { name: 'Tools' }).click();
  await page.getByRole('menuitem', { name: 'Align Sequencing Reads…' }).click();
  await page.locator('div[role="dialog"] input[type="file"]').setInputFiles({
    name: 'colony-7.fasta',
    mimeType: 'text/plain',
    buffer: Buffer.from(`>colony 7\n${read}\n`),
  });

  await expect(page.getByRole('cell', { name: 'colony 7' })).toBeVisible();
  await expect(page.getByRole('cell', { name: 'top' })).toBeVisible();
  await expect(page.getByRole('cell', { name: '99.2%' })).toBeVisible();
  // The one real difference, named as the change it is.
  await expect(page.getByRole('cell', { name: 'T → A' })).toBeVisible();
  await expect(page.getByText(/account for 124 of 1,078 bases/)).toBeVisible();

  await page.getByRole('button', { name: 'Look' }).click();
  // The three-line alignment shows the plasmid over the read.
  await expect(page.locator('div[role="dialog"] pre')).toContainText('plasmid');
});

test('says when a read belongs to a different construct', async ({ page }) => {
  await page.getByRole('menuitem', { name: 'Tools' }).click();
  await page.getByRole('menuitem', { name: 'Align Sequencing Reads…' }).click();
  await page.locator('div[role="dialog"] input[type="file"]').setInputFiles({
    name: 'wrong.fasta',
    mimeType: 'text/plain',
    buffer: Buffer.from(`>wrong\n${'ACTGGTCAATGCCATTGACAGTCCATGGATCAGTTGCAATCGGTACCATTGACCAGTTGCA'.repeat(4)}\n`),
  });
  await expect(page.getByRole('cell', { name: /no match on pDemo/ })).toBeVisible();
});

test('designs CRISPR guides and adds one as a feature', async ({ page }) => {
  await page.getByRole('menuitem', { name: 'Tools' }).click();
  await page.getByRole('menuitem', { name: 'Design CRISPR Guides…' }).click();
  const rows = page.locator('div[role="dialog"] tbody tr');
  await expect(rows.first()).toBeVisible();
  // Every spacer is 20 bases with an NGG PAM next to it.
  await expect(rows.first().locator('td').nth(1)).toHaveText(/^[ACGT]{20}/);
  await expect(rows.first().locator('td').nth(2)).toHaveText(/^[ACGT]GG$/);

  // Cas12a reads its PAM before the protospacer, and its spacer is longer.
  await page.getByLabel('Nuclease').selectOption('Cas12a (Cpf1)');
  await expect(rows.first().locator('td').nth(2)).toHaveText(/^TTT[ACG]$/);
  await expect(rows.first().locator('td').nth(1)).toHaveText(/^[ACGT]{23}/);

  await page.getByLabel('Nuclease').selectOption('SpCas9 (NGG)');
  await rows.first().getByRole('checkbox').check();
  await page.getByRole('button', { name: /^Add 1 as feature$/ }).click();
  await expect(page.getByRole('cell', { name: 'SpCas9 guide 1' })).toBeVisible();
});

/** Three fragments of one circle, each sharing 25 bases with the next. */
function gibsonFasta(): string {
  let seed = 12345;
  const random = () => {
    seed = (seed * 1103515245 + 12345) & 0x7fffffff;
    return (seed >>> 8) / 0x7fffff;
  };
  let circle = '';
  for (let i = 0; i < 900; i++) circle += 'ACGT'[Math.floor(random() * 4)] as string;
  const take = (from: number, to: number) =>
    to <= circle.length ? circle.slice(from, to) : circle.slice(from) + circle.slice(0, to - circle.length);
  return [
    `>partA\n${take(0, 325)}`,
    `>partB\n${take(300, 625)}`,
    `>partC\n${take(600, 925)}`,
  ].join('\n');
}

test('plans a Gibson assembly from three fragments', async ({ page }) => {
  await page.locator('input[type="file"]').first().setInputFiles({
    name: 'parts.fasta',
    mimeType: 'text/plain',
    buffer: Buffer.from(gibsonFasta()),
  });
  await expect(page.getByText('Opened 3 sequences.')).toBeVisible();

  await page.getByRole('menuitem', { name: 'Actions' }).click();
  await page.getByRole('menuitem', { name: 'Gibson Assembly…' }).click();
  const dialog = page.locator('div[role="dialog"]');
  // The three linear parts are ticked, the circular example plasmid is not.
  await expect(dialog.getByRole('row', { name: /partA/ })).toBeVisible();
  await expect(dialog.getByText(/The product is 900 bp and circular/)).toBeVisible();

  await page.getByRole('button', { name: 'Open the product' }).click();
  await expect(page.getByText(/Opened partA assembly, 900 bp/)).toBeVisible();
});

test('says what is wrong with a Golden Gate assembly', async ({ page }) => {
  await page.getByRole('menuitem', { name: 'Actions' }).click();
  await page.getByRole('menuitem', { name: 'Golden Gate Assembly…' }).click();
  const dialog = page.locator('div[role="dialog"]');
  await expect(dialog.getByRole('heading', { name: 'Golden Gate assembly' })).toBeVisible();
  // Only the circular example plasmid is open, and it has no BsaI site.
  await dialog.getByRole('checkbox').first().check();
  await expect(dialog.getByText(/at least two fragments|no BsaI site/)).toBeVisible();
});

test('optimises codons against usage measured from the open sequences', async ({ page }) => {
  await page.getByRole('menuitem', { name: 'Tools' }).click();
  await page.getByRole('menuitem', { name: 'Optimise Codons…' }).click();
  const dialog = page.locator('div[role="dialog"]');
  await expect(dialog.getByRole('row', { name: /Adaptation index/ })).toBeVisible();
  await expect(dialog.getByText(/The protein is unchanged/)).toBeVisible();

  // An enzyme that does not exist is named as such.
  await dialog.getByLabel(/Enzyme sites to keep out/).fill('EcoRI, NotAnEnzyme');
  await expect(dialog.getByText(/Not an enzyme Ligate knows: NotAnEnzyme/)).toBeVisible();

  await page.getByRole('button', { name: 'Open the optimised sequence' }).click();
  await expect(page.getByText(/Opened .*optimised/)).toBeVisible();
});

test('says when there is no codon usage to measure', async ({ page }) => {
  await page.getByRole('menuitem', { name: 'Tools' }).click();
  await page.getByRole('menuitem', { name: 'Optimise Codons…' }).click();
  const dialog = page.locator('div[role="dialog"]');
  await dialog.getByLabel('Host codon usage').selectOption('pasted');
  await expect(dialog.getByText('No codons were found in that table.')).toBeVisible();
  await dialog.locator('textarea').fill('GCU 90\nGCC 10\nAUG 20');
  await expect(dialog.getByText(/Measured against pasted table/)).toBeVisible();
});

test('draws a primer as an arrow with bumps where it does not match', async ({ page }) => {
  // A cloning primer carrying an EcoRI site on its 5' end, which the template lacks.
  await page.getByRole('menuitem', { name: 'Edit' }).click();
  await page.getByRole('menuitem', { name: 'Select All' }).click();
  await page.getByRole('menuitem', { name: 'Primers' }).click();
  await page.getByRole('menuitem', { name: 'Create Primer from Selection…' }).click();
  await page.getByLabel('Name').fill('lac_F EcoRI');
  await page.locator('textarea:not([data-seq-editor])').fill('GAATTCTTTACACTTTATGCTTCCGGCTCGTATG');
  await page.getByRole('button', { name: 'Add', exact: true }).click();
  await page.getByRole('button', { name: 'Sequence map' }).click();

  const primers = page.getByRole('img', { name: 'Primers' }).first();
  await expect(primers).toBeVisible();
  await expect(primers.locator('[data-primer-id]').filter({hasText:'lac_F EcoRI'}).first()).toBeVisible();
  await expect(page.locator('svg[aria-label="Primers"] polyline').first()).toBeVisible();
  await expect(page.locator('[data-pairing="mismatch"]')).toHaveCount(4);
});

test('keeps a sequencing run as an alignment and shows mismatches in red', async ({ page }) => {
  const promoter = 'TTTACACTTTATGCTTCCGGCTCGTATGTTGTGTGGAATTGTGAGCGGATAACAATTTCACACAGGA';
  const mcs = 'GAATTCGAGCTCGGTACCCGGGGATCCTCTAGAGTCGACCTGCAGGCATGCAAGCTT';
  const changed = `${promoter}${mcs.slice(0, 3)}A${mcs.slice(4)}`;

  await page.getByRole('menuitem', { name: 'Tools' }).click();
  await page.getByRole('menuitem', { name: 'Align Sequencing Reads…' }).click();
  await page.locator('div[role="dialog"] input[type="file"]').setInputFiles([
    { name: 'colony-7.fasta', mimeType: 'text/plain', buffer: Buffer.from(`>colony 7\n${changed}\n`) },
    { name: 'colony-9.fasta', mimeType: 'text/plain', buffer: Buffer.from(`>colony 9\n${promoter}${mcs}\n`) },
  ]);
  await expect(page.getByRole('cell', { name: 'colony 7' })).toBeVisible();

  await page.getByLabel('Name this run').fill('Plate 3');
  await page.getByLabel('Sequencing run date').fill('2026-12-18');
  await page.getByRole('button', { name: 'Keep as an alignment' }).click();

  // The Alignments view opens on what was kept, with the run date on it.
  await expect(page.getByText('Kept Plate 3, 2 reads.')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Plate 3' })).toBeVisible();
  await expect(page.getByText(/Sequencing run 2026-12-18/)).toBeVisible();
  await expect(page.getByText(/2 reads against pDemo/)).toBeVisible();

  // Every row is in step, and the one base that differs is in red.
  await expect(page.getByText(/Mean identity/)).toBeVisible();
  const red = page.locator('.text-coral').filter({ hasText: /^[ACGT-]+$/ });
  await expect(red.first()).toBeVisible();
  expect((await red.first().textContent())?.length).toBe(1);
});

test('aligns several sequences to each other', async ({ page }) => {
  let seed = 999;
  const random = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return (seed >>> 8) / 0x7fffff; };
  let base = '';
  for (let i = 0; i < 300; i++) base += 'ACGT'[Math.floor(random() * 4)] as string;
  const shorter = `${base.slice(0, 150)}${base.slice(156)}`;

  await page.locator('input[type="file"]').first().setInputFiles({
    name: 'family.fasta',
    mimeType: 'text/plain',
    buffer: Buffer.from(`>variant A\n${base}\n>variant B\n${shorter}\n`),
  });
  await expect(page.getByText('Opened 2 sequences.')).toBeVisible();

  await page.getByRole('menuitem', { name: 'Tools' }).click();
  await page.getByRole('menuitem', { name: 'Compare Sequences…' }).click();
  const dialog = page.locator('div[role="dialog"]');
  await dialog.getByRole('checkbox').nth(1).check();
  await dialog.getByRole('checkbox').nth(2).check();
  await dialog.getByRole('checkbox').first().uncheck();
  await dialog.getByLabel('Name this alignment').fill('Variants');
  await page.getByRole('button', { name: 'Align them' }).click();

  await expect(page.getByRole('heading', { name: 'Variants' })).toBeVisible();
  await expect(page.getByText(/2 sequences, aligned to each other/)).toBeVisible();
  // The six missing bases show as a run of gaps, in red.
  await expect(page.locator('.text-coral').filter({ hasText: /-{3,}/ }).first()).toBeVisible();
});

test('creates a notebook entry and a protein from the New dialog', async ({ page }) => {
  await page.getByRole('navigation',{name:'Main'}).getByRole('button', { name: 'Create new' }).click();
  await page.getByRole('button', { name: /Notebook entry/ }).click();
  await page.getByLabel('Name').fill('Day 1 digest');
  await page.getByRole('dialog', { name: 'New' }).getByRole('button', { name: 'Create' }).click();
  await expect(page.getByLabel('Entry title')).toHaveValue('Day 1 digest');
  await page.getByLabel('Entry text').fill('Cut pDemo with EcoRI.');
  await page.getByRole('button',{name:'Insert',exact:true}).click();
  await page.getByRole('button', { name: 'Add table' }).click();
  await page.getByLabel('Table caption').fill('Digest checks');
  await page.getByLabel('Column 1 heading').fill('Lane');
  await page.getByLabel('Row 1, Lane').fill('1');
  await page.getByRole('button', { name: 'Add row' }).click();
  await expect(page.getByLabel('Row 3, Lane')).toBeVisible();

  await page.getByRole('navigation',{name:'Main'}).getByRole('button', { name: 'Create new' }).click();
  await page.getByRole('button', { name: /^Protein/ }).click();
  await page.getByLabel('Name').fill('Test protein');
  await page.getByLabel('Residues (optional)').fill('MKWVTFISLLW');
  await page.getByRole('dialog', { name: 'New' }).getByRole('button', { name: 'Create' }).click();
  await expect(page.getByText('Residues')).toBeVisible();
  await expect(page.getByText('11', { exact: true })).toBeVisible();
});

test('translates a plasmid into a protein of its own', async ({ page }) => {
  await page.getByRole('menuitem', { name: 'Sequence' }).click();
  await page.getByRole('menuitem', { name: 'Translate to Protein…' }).click();
  await page.getByRole('button', { name: 'Create protein' }).click();
  await expect(page.getByText(/Translated from pDemo/)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Composition' })).toBeVisible();

  // The new protein sits in the file manager under the plasmid it came from,
  // in the same folder, with the dependency spelled out.
  const sidebar = page.getByRole('complementary');
  await expect(sidebar.getByText('translated from')).toBeVisible();
  await expect(sidebar.getByRole('button', { name: 'pDemo protein' })).toBeVisible();
});

test('walks the primer wizard and keeps the pair in the repository', async ({ page }) => {
  await page.getByRole('menuitem', { name: 'Primers' }).click();
  await page.getByRole('menuitem', { name: 'Primer Wizard…' }).click();
  await expect(page.getByRole('dialog', { name: /What to amplify/ })).toBeVisible();
  await page.getByRole('button', { name: 'Next' }).click();
  await page.getByLabel('Restriction site').first().selectOption('EcoRI');
  await page.getByRole('button', { name: 'Next' }).click();
  await expect(page.getByRole('cell', { name: /GAATTC/ })).toBeVisible();
  await page.getByRole('button', { name: 'Save both primers' }).click();
  await expect(page.getByRole('cell', { name: 'pDemo_F' }).first()).toBeVisible();
  await page.getByRole('tab',{name:'Repository'}).click();
  await expect(page.getByText('Primer repository')).toBeVisible();
  await expect(page.getByText('2 kept')).toBeVisible();
});

test('imports primers pasted from a spreadsheet', async ({ page }) => {
  await page.getByRole('menuitem', { name: 'Primers' }).click();
  await page.getByRole('menuitem', { name: 'Import Primers…' }).click();
  await page.getByLabel('Primer table').fill('Name\tSequence\nM13 fwd\tGTAAAACGACGGCCAGT\nMCS fwd\tGAATTCGAGCTCGGTACCCGG');
  await expect(page.getByText(/Reading names from Name/)).toBeVisible();
  await page.getByRole('button', { name: 'Import 2 primers' }).click();
  await page.getByRole('tab',{name:'Repository'}).click();
  await expect(page.getByText('2 kept')).toBeVisible();
  await expect(page.getByRole('cell', { name: 'M13 fwd', exact: true })).toBeVisible();
});

test('searches every file by pasted bases, not just by name', async ({ page }) => {
  await page.getByRole('button', { name: 'Search', exact: true }).click();
  const search = page.getByRole('complementary', { name: 'Search' });
  await search.getByLabel('Search everything').fill('GAATTCGAGCTCGGTACC');
  await expect(search.getByText(/2 matches in 1 file, on both strands/)).toBeVisible();
  await search.getByRole('button', { name: /forward strand, bases/ }).click();
  // Opening a hit selects those bases on the sequence map.
  await expect(page.locator('footer')).toContainText('55.56%');

  await search.getByLabel('Search everything').fill('lac');
  await expect(search.getByRole('button', { name: /lac promoter, promoter/ })).toBeVisible();
});

test('undoes an edit to the sequence, and redoes it', async ({ page }) => {
  await page.getByRole('menuitem', { name: 'Sequence' }).click();
  await page.getByRole('menuitem', { name: 'Insert Bases…' }).click();
  await page.getByLabel('Bases to insert').fill('GGGGGGGG');
  await page.getByRole('button', { name: 'Insert' }).click();
  // The file list carries the length, which the status line does not once it
  // is showing what just happened.
  const files = page.getByRole('complementary').first();
  await expect(files.getByText('1,086 bp')).toBeVisible();

  await page.getByRole('menuitem', { name: 'Edit' }).click();
  await page.getByRole('menuitem', { name: 'Undo' }).click();
  await expect(files.getByText('1,078 bp')).toBeVisible();

  await page.getByRole('menuitem', { name: 'Edit' }).click();
  await page.getByRole('menuitem', { name: 'Redo' }).click();
  await expect(files.getByText('1,086 bp')).toBeVisible();
});

test('a primer edited in the repository changes on the sequence too', async ({ page }) => {
  await page.getByRole('button', { name: 'Primers', exact: true }).click();
  await page.getByRole('tab',{name:'Repository'}).click();
  await page.getByLabel('New primer name').fill('oBLR10');
  await page.getByLabel('New primer sequence').fill('TTTACACTTTATGCTTCCGGCTCG');
  await page.getByRole('button', { name: 'add', exact: true }).click();
  await page.getByLabel('Name of oBLR10').click({button:'right'});
  await page.getByRole('menuitem',{name:'Attach to sequence…'}).click();
  await page.getByRole('dialog').getByRole('button',{name:'Attach'}).click();

  // Renaming the repository entry renames it wherever it is used.
  await page.getByLabel('Name of oBLR10').fill('oBLR11');
  await expect(page.getByLabel('Name of oBLR11')).toHaveValue('oBLR11');
  // The sequence carries the same primer, not a copy, so its name follows.
  await page.getByRole('tab',{name:'Primers'}).click();
  await expect(page.getByRole('cell', { name: 'oBLR11', exact: true }).first()).toBeVisible();
  await expect(page.locator('[data-primer-id]').filter({hasText:'oBLR11'}).first()).toBeVisible();
});

test('orders primers the way their names read', async ({ page }) => {
  await page.getByRole('button', { name: 'Primers', exact: true }).click();
  await page.getByRole('tab',{name:'Repository'}).click();
  for (const [name, seq] of [['oBLR9', 'AAAACCCCGGGGTTTTAAAA'], ['oBLR215', 'CCCCGGGGTTTTAAAACCCC'], ['oBLR10', 'GGGGTTTTAAAACCCCGGGG']]) {
    await page.getByLabel('New primer name').fill(name as string);
    await page.getByLabel('New primer sequence').fill(seq as string);
    await page.getByRole('button', { name: 'add', exact: true }).click();
  }
  const names = await page.locator('input[aria-label^="Name of "]').evaluateAll(
    (inputs) => inputs.map((i) => (i as HTMLInputElement).value),
  );
  expect(names).toEqual(['oBLR9', 'oBLR10', 'oBLR215']);
});

test('shows where a cloned sequence came from, with a link back', async ({ page }) => {
  await page.getByRole('menuitem', { name: 'Sequence' }).click();
  await page.getByRole('menuitem', { name: 'Translate to Protein…' }).click();
  await page.getByRole('button', { name: 'Create protein' }).click();
  await expect(page.getByText(/Translated from pDemo/)).toBeVisible();
  // The protein says which sequence it came from, and the name is a link back.
  await page.getByRole('paragraph').filter({ hasText: 'Made by translated from' })
    .getByRole('button', { name: 'pDemo' }).click();
  await expect(page.getByRole('button', { name: 'Sequence map' })).toBeVisible();
});

test('opens a GenBank file dropped on the window', async ({ page }) => {
  const genbank = [
    'LOCUS       pDropTest                 24 bp    DNA     circular SYN 20-DEC-2026',
    'FEATURES             Location/Qualifiers',
    '     misc_feature    1..12',
    '                     /label="dropped part"',
    'ORIGIN',
    '        1 gaattcatgg ccatggatcc aaaa',
    '//',
    '',
  ].join('\n');
  const transfer = await page.evaluateHandle((text) => {
    const dt = new DataTransfer();
    dt.items.add(new File([text], 'pDropTest.gb', { type: 'text/plain' }));
    return dt;
  }, genbank);
  await page.locator('.seq-mono').first().dispatchEvent('dragover', { dataTransfer: transfer });
  await page.locator('.seq-mono').first().dispatchEvent('drop', { dataTransfer: transfer });
  await expect(page.getByText('Opened 1 sequence.')).toBeVisible();
  await expect(page.getByText('pDropTest').first()).toBeVisible();
});

test.describe('editing bases in Sequence Map', () => {
  /** The screen position of the gap before base `column` (0-based) on line `line`. */
  async function gap(page: import('@playwright/test').Page, line: number, column: number) {
    const bases = page.locator('[data-line] [data-bases]').nth(line);
    const box = (await bases.boundingBox())!;
    const count = Number(await bases.getAttribute('data-bases'));
    return { x: box.x + (box.width / count) * column, y: box.y + box.height / 2 };
  }

  async function sequenceLength(page: import('@playwright/test').Page) {
    await page.getByRole('menuitem', { name: 'Edit' }).click();
    await page.getByRole('menuitem', { name: 'Select All' }).click();
    // The hidden text box behind the bases holds whatever is selected.
    const length = (await page.locator('textarea[data-seq-editor]').inputValue()).length;
    await page.keyboard.press('Escape');
    return length;
  }

  test('dragging selects across lines, highlighted over every row', async ({ page }) => {
    const from = await gap(page, 0, 5);
    const to = await gap(page, 1, 10);
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(to.x, to.y, { steps: 8 });
    await page.mouse.up();
    const perLine = Number(await page.locator('[data-line] [data-bases]').first().getAttribute('data-bases'));
    await expect(page.locator('textarea[data-seq-editor]')).toHaveValue(new RegExp(`^[A-Z]{${perLine - 5 + 10}}$`));
    // The highlight spans the whole height of both lines, annotations included.
    const firstLine = page.locator('[data-line]').first();
    const highlight = firstLine.locator('div.pointer-events-none.absolute').first();
    const lineBox = (await firstLine.boundingBox())!;
    const highlightBox = (await highlight.boundingBox())!;
    expect(Math.abs(highlightBox.height - lineBox.height)).toBeLessThan(1);
  });

  test('typing, backspace and delete change the bases', async ({ page }) => {
    const before = await sequenceLength(page);
    const at = await gap(page, 0, 3);
    await page.mouse.click(at.x, at.y);
    // Typing gathers the bases; Enter opens the box, and Enter again commits.
    await page.keyboard.type('gattaca');
    await expect(page.locator('footer')).toContainText('Typing GATTACA');
    await page.keyboard.press('Enter');
    await expect(page.getByRole('dialog', { name: /Insert bases at 4/ })).toBeVisible();
    await page.keyboard.press('Enter');
    await expect(page.locator('[data-bases]').first()).toContainText('GATTACA');
    expect(await sequenceLength(page)).toBe(before + 7);
    // One base beside the cursor goes without a box, since undo is one keystroke.
    await page.mouse.click(at.x, at.y);
    await page.keyboard.press('Delete');
    expect(await sequenceLength(page)).toBe(before + 6);
  });

  test('copy, then paste somewhere else', async ({ page, context }) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    const before = await sequenceLength(page);
    const from = await gap(page, 0, 0);
    const to = await gap(page, 0, 10);
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(to.x, to.y, { steps: 4 });
    await page.mouse.up();
    await page.keyboard.press('ControlOrMeta+C');
    const copied = await page.evaluate(() => navigator.clipboard.readText());
    expect(copied).toHaveLength(10);
    const there = await gap(page, 1, 4);
    await page.mouse.click(there.x, there.y);
    await page.keyboard.press('ControlOrMeta+V');
    await expect(page.getByRole('dialog', { name: /Insert bases/ })).toBeVisible();
    await page.keyboard.press('Enter');
    expect(await sequenceLength(page)).toBe(before + 10);
  });

  test('right-click offers Copy special and Create primer', async ({ page, context }) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    const from = await gap(page, 0, 0);
    const to = await gap(page, 0, 9);
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(to.x, to.y, { steps: 4 });
    await page.mouse.up();
    const bases = (await page.locator('[data-bases]').first().innerText()).slice(0, 9);
    await page.mouse.click(from.x + 10, from.y, { button: 'right' });
    await page.getByRole('menuitem', { name: 'Copy special' }).hover();
    await page.getByRole('menuitem', { name: 'Reverse complement' }).click();
    const copied = await page.evaluate(() => navigator.clipboard.readText());
    const pairs: Record<string, string> = { A: 'T', T: 'A', G: 'C', C: 'G' };
    expect(copied).toBe([...bases].reverse().map((b) => pairs[b] ?? 'N').join(''));

    await page.mouse.click(from.x + 10, from.y, { button: 'right' });
    await page.getByRole('menuitem', { name: 'Create primer' }).hover();
    await page.getByRole('menuitem', { name: 'Reverse primer' }).click();
    await expect(page.getByText('Create reverse primer')).toBeVisible();
    await expect(page.locator('textarea:not([data-seq-editor])')).toHaveValue(copied);
  });

  test('the inspector toolbar holds Annotations, Primers and Alignments with Create buttons', async ({ page }) => {
    const bar = page.getByRole('navigation', { name: 'Panels' });
    // Icons only, named for screen readers and on hover.
    const names = await bar.getByRole('button').evaluateAll((buttons) => buttons.map((b) => b.getAttribute('aria-label')));
    expect(names).toEqual(['Annotations', 'Enzymes', 'Primers', 'History', 'Alignments', 'Export files']);
    await bar.getByRole('button', { name: 'Alignments' }).click();
    await page.getByRole('button', { name: /Create alignment/ }).click();
    await expect(page.getByRole('menuitem', { name: /Align sequencing reads/ })).toBeVisible();
  });

  test('deleting a selection asks first', async ({ page }) => {
    const before = await sequenceLength(page);
    const from = await gap(page, 0, 2);
    const to = await gap(page, 0, 12);
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(to.x, to.y, { steps: 4 });
    await page.mouse.up();
    await page.keyboard.press('Backspace');
    const ask = page.getByRole('dialog', { name: /Delete 10 bases/ });
    await expect(ask).toBeVisible();
    await ask.getByRole('button', { name: 'Cancel' }).click();
    // Nothing was removed, and the selection is still there to try again.
    await expect(page.locator('footer')).toContainText(`${before.toLocaleString('en-US')}`);
    await page.keyboard.press('Backspace');
    await page.getByRole('dialog').getByRole('button', { name: 'Delete' }).click();
    expect(await sequenceLength(page)).toBe(before - 10);
  });

  test('the bottom bar gives the cursor position', async ({ page }) => {
    const footer = page.locator('footer');
    await expect(footer).toContainText('Bases');
    await expect(footer).toContainText('Position');
    const from = await gap(page, 0, 0);
    const to = await gap(page, 0, 20);
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(to.x, to.y, { steps: 4 });
    await page.mouse.up();
    for (const label of ['Bases', 'Start', 'End', 'Length', 'GC', 'Melting temp']) {
      await expect(footer).toContainText(label);
    }
    await expect(footer).toContainText('1,078');
  });

  test('annotation bars line up with the bases they cover', async ({ page }) => {
    // The AmpR promoter runs 1-60, so its bar ends exactly where base 60 ends.
    const bar = page.getByRole('button', { name: 'AmpR promoter' }).first();
    const bases = page.locator('[data-line] [data-bases]').first();
    const barBox = (await bar.boundingBox())!;
    const baseBox = (await bases.boundingBox())!;
    const perLine = Number(await bases.getAttribute('data-bases'));
    const charWidth = baseBox.width / perLine;
    expect(Math.abs(barBox.x - baseBox.x)).toBeLessThan(1);
    expect(Math.abs(barBox.width - 60 * charWidth)).toBeLessThan(1.5);
  });

  test('a coding annotation can open as a protein file of its own', async ({ page }) => {
    const from = await gap(page, 0, 0);
    const to = await gap(page, 0, 30);
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(to.x, to.y, { steps: 4 });
    await page.mouse.up();
    await page.mouse.click(from.x + 20, from.y, { button: 'right' });
    await page.getByRole('menuitem', { name: 'Create annotation' }).click();
    await page.getByLabel('Name').fill('TestCDS');
    await page.getByLabel('Type').selectOption('CDS');
    await page.getByLabel(/Also open the translation/).check();
    await page.getByRole('button', { name: 'Save annotation' }).click();
    await expect(page.getByText(/TestCDS protein: 10 residues/)).toBeVisible();
    await expect(page.getByRole('button', { name: 'TestCDS protein' }).first()).toBeVisible();
  });

  test('the translation is drawn as coloured residues over its codons', async ({ page }) => {
    const residues = page.locator('[title^="M at AmpR"], [title$="at AmpR"]');
    await expect(residues.first()).toBeVisible();
    const colors = await residues.evaluateAll((nodes) =>
      [...new Set(nodes.slice(0, 20).map((n) => getComputedStyle(n).backgroundColor))]);
    expect(colors.length).toBeGreaterThan(3);
  });
});

test('opens a SnapGene .dna file from the Open dialog', async ({ page }) => {
  const dna = readFileSync(fileURLToPath(new URL('../src/core/__tests__/fixtures/sample-f.dna', import.meta.url)));
  await page.locator('input[type="file"]').first().setInputFiles({
    name: 'sample-f.dna',
    mimeType: 'application/octet-stream',
    buffer: dna,
  });
  await expect(page.getByText('Opened 1 sequence.')).toBeVisible();
  await expect(page.getByText('FeatureB').first()).toBeVisible();
});
