import { mockWorld } from '../test/mockWorld';
import { expect, test } from './fixtures';

test('a region lists its hotels and restaurants, and the list can be searched', async ({ app }) => {
  await app.startWith({ top: {}, hotels: {} });
  await app.open();
  await app.sign('Hochspitz').click();
  const hotels = app.results.getByRole('region', { name: 'Hotels' });
  await expect(hotels.getByRole('heading')).toHaveText('Hotels in this region: 80');
  await expect(app.results.locator('.rows li', { hasText: 'Hotels' })).toContainText('80');
  await expect(app.results.getByRole('region', { name: 'Restaurants' }).getByRole('heading')).toHaveText('Restaurants in this region: 100');
  await expect(hotels.getByRole('listitem')).toHaveCount(8);
  await hotels.getByRole('button', { name: 'Show more (72 left)' }).click();
  await expect(hotels.getByRole('listitem')).toHaveCount(48);
  await hotels.getByRole('searchbox').fill('hochspitz 77');
  await expect(hotels.getByRole('listitem')).toHaveCount(1);
  await expect(hotels.getByRole('link')).toHaveAttribute('href', /google\.com\/maps\/search.*Hochspitz%2077/);
  await hotels.getByRole('searchbox').fill('nowhere');
  await expect(hotels).toContainText('No match for “nowhere”');
});

test('a small hexagon says how far it looked and what is really inside', async ({ app, page }) => {
  await app.startWith({ top: {}, hotels: {} });
  await app.open();
  await app.sign('Hochspitz').click();
  await expect(app.legend.getByRole('status')).toHaveText('Fine detail: 5 km² per hexagon');
  const { x, y } = await app.mapCentre();
  await page.mouse.move(x, y);
  await expect(app.tip).toContainText('Hotels within 9 km80');
  await page.mouse.click(x, y);
  const hotels = app.results.getByRole('region', { name: 'Hotels' });
  await expect(hotels.getByRole('heading')).toHaveText('Hotels within 9 km: 80');
  await expect(hotels).toContainText('12 of them inside this hexagon.');
  await expect(hotels.getByRole('listitem').first()).toContainText('here');
});

test('the details still open when the list cannot be loaded', async ({ app }) => {
  await app.useData({ ...mockWorld(), placeFiles: {} });
  await app.startWith({ top: {} });
  await app.open();
  await app.sign('Hochspitz').click();
  await expect(app.results).toContainText('The hotels and restaurants could not be loaded.');
  await expect(app.score()).toHaveText('100');
});

test('only hotels count, until you ask for B&Bs and holiday homes too', async ({ app, page }) => {
  await app.startWith({ hotels: {} });
  await app.open();
  await app.sign('Hochspitz').click();
  const only = app.controls.getByLabel('Only hotels');
  await expect(only).toBeChecked();
  const row = (name: string) => app.results.locator('.rows li', { hasText: name });
  await expect(row('Hotels')).toContainText('80');
  await only.uncheck();
  await expect(app.switch('Places to stay')).toBeChecked();
  await expect(row('Places to stay')).toContainText('100');
  const stays = app.results.getByRole('region', { name: 'Places to stay' });
  await expect(stays.getByRole('heading')).toHaveText('Places to stay in this region: 100');
  await stays.getByRole('searchbox').fill('bed and');
  await expect(stays.getByRole('listitem').first()).toContainText('Pension Hochspitz');
  const { x, y } = await app.mapCentre();
  await page.mouse.move(x, y);
  await expect(app.tip).toContainText('Places to stay within 9 km100');
  await page.reload();
  await app.ready();
  await expect(app.controls.getByLabel('Only hotels')).not.toBeChecked();
});
