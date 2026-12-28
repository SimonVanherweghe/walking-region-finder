import { expect, test } from './fixtures';

test('a region can be compared with all others', async ({ app, page }) => {
  await app.startWith({ top: {} });
  await app.open();
  await app.sign('Heuvelberg').click();
  await app.results.getByRole('button', { name: 'Find similar regions' }).click();
  await expect(app.results.getByRole('heading', { name: 'Similar to Heuvelberg' })).toBeVisible();
  await expect(app.legend).toContainText('Similar to Heuvelberg');
  await expect(app.legend).toContainText('Very similar');
  await expect(app.sign('Heuvelberg')).toHaveCount(0);
  const first = app.signs.first();
  await expect(first).toContainText('Vlakwijk');

  // Opening one shows both values for every layer.
  await first.click();
  await expect(app.results.locator('.score')).toContainText('similar to Heuvelberg');
  await expect(app.results.locator('.rows li', { hasText: 'Villages and hamlets' })).toContainText('15 (12)');
  await expect(app.results.locator('.rows')).not.toContainText('off');
  await page.mouse.move((await app.mapCentre()).x, (await app.mapCentre()).y);
  await expect(app.tip).toContainText('similar to Heuvelberg');

  await app.results.getByRole('button', { name: 'Back to list' }).click();
  await app.results.getByRole('button', { name: 'Stop comparing' }).click();
  await expect(app.results.getByRole('heading', { name: 'Best matches' })).toBeVisible();
  await expect(app.legend).toContainText('1 layer combined');
});

test('comparing follows the months, and an example ends it', async ({ app }) => {
  await app.startWith({ top: {} });
  await app.open();
  await app.sign('Heuvelberg').click();
  await app.results.getByRole('button', { name: 'Find similar regions' }).click();
  await expect(app.results).toContainText('for Jul.');
  await app.controls.getByRole('button', { name: 'Feb' }).click();
  await expect(app.results).toContainText('for Feb, Jul.');
  await app.controls.getByRole('button', { name: 'High mountains' }).click();
  await expect(app.results.getByRole('heading', { name: 'Best matches' })).toBeVisible();
});

test('villages are a layer', async ({ app }) => {
  await app.startWith({ villages: { lo: 0.55 } });
  await app.open();
  await expect(app.switch('Villages and hamlets')).toBeChecked();
  await expect(app.signs.first()).toContainText('Vlakwijk');
});

test('while comparing, settings without influence are dimmed and the others still work', async ({ app, page }) => {
  await app.startWith({ top: {} });
  await app.open();
  await app.sign('Heuvelberg').click();
  await app.results.getByRole('button', { name: 'Find similar regions' }).click();
  await expect(app.controls).toContainText('Comparing with Heuvelberg');
  const layer = app.controls.locator('.layer').filter({ hasText: 'Summit height' });
  await expect(layer.locator('.switch')).toHaveCSS('opacity', '0.4');
  await expect(layer.locator('.switch')).toHaveAttribute('inert');
  await expect(layer.locator('.opts')).toHaveCSS('opacity', '0.4');
  // These do count, so they show even with their layers off.
  await app.controls.getByLabel('Only hotels').uncheck();
  await expect(app.controls.getByLabel('Only with these airlines')).toBeVisible();
  await expect(app.controls.getByRole('button', { name: 'Feb' })).toBeEnabled();
  await page.getByRole('button', { name: 'Stop comparing' }).click();
  await expect(layer.locator('.switch')).toHaveCSS('opacity', '1');
  await expect(app.controls.getByLabel('Only hotels')).toHaveCount(0);
});

test('reset all goes back to a first visit', async ({ app, page }) => {
  await app.startWith({ relief: {}, hotels: {}, drive: {} }, { months: [1], onlyHotels: false, minDestinations: 1 });
  await app.open();
  await page.locator('#hex').check();
  await app.signs.first().click();
  await app.results.getByRole('button', { name: 'Find similar regions' }).click();
  await app.controls.getByRole('button', { name: 'Reset all' }).click();
  await expect(app.results.getByRole('heading', { name: 'Best matches' })).toBeVisible();
  await expect(app.controls.getByRole('button', { name: 'Rolling hills' })).toHaveAttribute('aria-pressed', 'true');
  await expect(app.switch('Valley-to-summit climb')).not.toBeChecked();
  await expect(app.controls.getByLabel('Only hotels')).toBeChecked();
  await expect(page.locator('#small')).toBeChecked();
  await expect(page.locator('#hex')).not.toBeChecked();
  await page.reload();
  await app.ready();
  await expect(app.controls.getByRole('button', { name: 'Rolling hills' })).toHaveAttribute('aria-pressed', 'true');
});
