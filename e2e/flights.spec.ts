import { expect, test } from './fixtures';

test.beforeEach(async ({ app }) => {
  await app.startWith({ drive: { hi: 0.5 } });
  await app.open();
});

test('small airports are skipped until you ask for them', async ({ app }) => {
  const drive = app.layer('Drive from the airport');
  await expect(drive.getByRole('status')).toHaveText('3 airports match');
  await app.sign('Heuvelberg').click();
  await expect(app.results.locator('.air').first()).toContainText('Heuvel Airport (ZZH)');
  await drive.getByLabel('Skip airports with fewer').uncheck();
  await expect(drive.getByRole('status')).toHaveText('4 airports match');
  await expect(app.results.locator('.air').first()).toContainText('Small Strip (ZZS)');
  await expect(app.results.locator('.air').first()).toContainText('20 min');
});

test('filters on airline, with the mouse, and clears again', async ({ app }) => {
  const drive = app.layer('Drive from the airport'), field = drive.getByRole('combobox', { name: 'Only with these airlines' });
  await field.fill('peak');
  await drive.getByRole('option', { name: 'Peak Wings' }).click();
  await expect(drive.getByRole('status')).toHaveText('2 airports match');
  await expect(app.signs).toHaveCount(2);
  await expect(app.sign('Heuvelberg')).toHaveCount(0);
  await drive.getByRole('button', { name: 'Remove Peak Wings' }).click();
  await expect(drive.getByRole('status')).toHaveText('3 airports match');
});

test('finds an origin without accents, by keyboard', async ({ app }) => {
  const drive = app.layer('Drive from the airport'), field = drive.getByRole('combobox', { name: 'Direct flight from' });
  await field.fill('zuri');
  await expect(drive.getByRole('listbox').getByRole('option')).toHaveText(['Zürimock (ZO1)']);
  await field.press('Enter');
  await expect(drive.getByRole('button', { name: 'Remove Zürimock' })).toBeVisible();
  await field.press('Backspace');
  await expect(drive.getByRole('button', { name: 'Remove Zürimock' })).toHaveCount(0);
  await field.press('Escape');
  await expect(drive.getByRole('listbox')).toHaveCount(0);
});

test('airline and origin must be on the same route', async ({ app }) => {
  const drive = app.layer('Drive from the airport');
  await drive.getByRole('combobox', { name: 'Only with these airlines' }).fill('peak');
  await drive.getByRole('option', { name: 'Peak Wings' }).click();
  await drive.getByRole('combobox', { name: 'Direct flight from' }).fill('zuri');
  await drive.getByRole('option', { name: 'Zürimock' }).click();
  // Alpen has both, but Peak Wings does not fly there from Zürimock.
  await expect(drive.getByRole('status')).toHaveText('1 airport matches');
  await expect(app.signs).toHaveCount(1);
  await expect(app.sign('Costa Mocka')).toBeVisible();
});

test('explains filters that match nothing', async ({ app }) => {
  const drive = app.layer('Drive from the airport'), field = drive.getByRole('combobox', { name: 'Only with these airlines' });
  await field.fill('nonsense');
  await expect(drive.getByRole('listbox')).toContainText('No match for “nonsense”');
  await field.fill('tiny');
  await drive.getByRole('option', { name: 'Tiny Jet' }).click();
  await expect(drive.getByRole('status')).toHaveText('No airport matches these filters');
  await expect(app.signs).toHaveCount(0);
});
