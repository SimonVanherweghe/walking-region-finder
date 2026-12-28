import { test as plain } from '@playwright/test';
import { mockWorld } from '../test/mockWorld';
import { expect, test } from './fixtures';

const KEY = 'walking-region-finder-1';

test('settings survive a reload', async ({ app, page }) => {
  await app.open();
  await app.controls.getByRole('button', { name: 'Winter sun' }).click();
  await app.toggle('Restaurants');
  await app.layer('Restaurants').getByLabel('Must have').check();
  await page.reload();
  await app.ready();
  await expect(app.switch('Restaurants')).toBeChecked();
  await expect(app.layer('Restaurants').getByLabel('Must have')).toBeChecked();
  await expect(app.switch('Steepness')).not.toBeChecked();
  await expect(app.controls.getByRole('button', { name: 'Jan', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await expect(app.controls.getByRole('button', { name: 'Jul', exact: true })).toHaveAttribute('aria-pressed', 'false');
});

test('a saved airline still means the same one after a data update', async ({ app, page }) => {
  await app.startWith({ drive: {} }, { airlines: ['Peak Wings', 'Gone Bankrupt'], origins: ['ZO1'] });
  const w = mockWorld();
  // Peak Wings moves from 1 to 2, Tiny Jet from 2 to 1.
  w.airports.airlines = ['Mock Air', 'Tiny Jet', 'Peak Wings'];
  w.airports.routes = w.airports.routes.map((rs) => rs.map(([to, ...a]) => [to, ...a.map((x) => [0, 2, 1][x])]));
  await app.useData(w);
  await app.open();
  await expect(app.controls.locator('.chips button')).toHaveText([/Peak Wings/, /Zürimock/]);
  await expect(app.layer('Drive from the airport').getByRole('status')).toHaveText('1 airport matches');
  expect(await page.evaluate((k) => JSON.parse(localStorage.getItem(k)!).ctx.airlines, KEY)).toEqual(['Peak Wings']);
});

for (const bad of ['not json', 'null', '{}', '{"ctx":{"months":[]}}', '{"ctx":{"months":[6]}}', '{"ctx":{"months":[99]}}']) {
  test(`damaged saved settings do not break the app: ${bad}`, async ({ app, page }) => {
    await page.addInitScript(([k, v]) => localStorage.setItem(k, v), [KEY, bad]);
    await app.open();
    await expect(app.signs.first()).toContainText('Heuvelberg');
  });
}

test('a missing data file gives an error message', async ({ app, page }) => {
  await page.route('**/data/towns.json', (r) => r.fulfill({ status: 404 }));
  await page.goto('./');
  await expect(page.getByRole('alert')).toHaveText('Could not load towns.json (404)');
});

test('incomplete region data gives an error message', async ({ app, page }) => {
  const w = mockWorld();
  await app.useData({ ...w, cells: w.cells.slice(0, 500) });
  await page.goto('./');
  await expect(page.getByRole('alert')).toContainText('arrived incomplete');
});

test('on a phone the map comes first and the page scrolls to the settings', async ({ app, page }) => {
  await page.setViewportSize({ width: 390, height: 800 });
  await app.open();
  const top = async (s: string) => (await page.locator(s).boundingBox())!.y;
  expect(await top('main')).toBeLessThan(await top('.results'));
  expect(await top('.results')).toBeLessThan(await top('.controls'));
  await app.toggle('Restaurants');
  await expect(app.switch('Restaurants')).toBeChecked();
  expect(await page.evaluate(() => scrollY)).toBeGreaterThan(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
});

// The only test on the published dataset: catches files that no longer fit the app.
plain('the real data loads and gives a full list', async ({ page }) => {
  await page.goto('./');
  await expect(page.locator('.sign')).toHaveCount(12);
  await expect(page.getByRole('alert')).toHaveCount(0);
  await page.locator('.sign').first().click();
  await expect(page.getByText('Fine detail: 5 km² per hexagon')).toBeVisible();
});
