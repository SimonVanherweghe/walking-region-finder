import { mockWorld } from '../test/mockWorld';
import { expect, test, type App } from './fixtures';

const status = (app: App) => app.legend.getByRole('status');
/** Open Hochspitz from the list, which zooms to its middle. */
async function zoomIn(app: App) {
  await app.sign('Hochspitz').click();
  await expect(status(app)).toHaveText('Fine detail: 5 km² per hexagon');
}

test('detail loads only after zooming in, and goes away again', async ({ app, page }) => {
  const files: string[] = [];
  page.on('request', (r) => { if (r.url().includes('/data/fine/')) files.push(r.url()); });
  await app.startWith({ top: {} });
  await app.open();
  await expect(status(app)).toHaveText('Zoom in for finer detail');
  expect(files).toEqual([]);
  await zoomIn(app);
  expect(files.length).toBeGreaterThan(0);
  for (let i = 0; i < 2; i++) await page.getByRole('button', { name: 'Zoom out' }).click();
  await expect(status(app)).toHaveText('Zoom in for finer detail');
  const loaded = files.length;
  await app.results.getByRole('button', { name: 'Back to list' }).click();
  await zoomIn(app);
  expect(files, 'files are kept, not loaded twice').toHaveLength(loaded);
});

test('a small hexagon has its own values, and leads to the whole region', async ({ app, page }) => {
  await app.startWith({ top: { hi: 0.92 }, drive: {} });
  await app.open();
  await zoomIn(app);
  const row = (name: string) => app.results.locator('.rows li', { hasText: name });
  await expect(row('Summit height')).toContainText('3,200 m');
  const { x, y } = await app.mapCentre();
  await page.mouse.click(x, y);
  await expect(app.results).toContainText('This spot, about 5 km²');
  await expect(row('Summit height')).toContainText('3,500 m');
  await expect(row('Average temperature')).toContainText('9 °C');
  await expect(row('Drive from the airport')).toContainText('1 h 20');
  await expect(app.results.locator('.air')).toContainText('1 h 20');
  // 3,500 m is 0.08 of the slider past the range: 68 for height, 100 for the drive
  await expect(app.score()).toHaveText('84');
  await app.results.getByRole('button', { name: 'Show the whole region' }).click();
  await expect(row('Summit height')).toContainText('3,200 m');
  await expect(app.score()).toHaveText('100');
});

test('an open spot follows the settings after zooming out', async ({ app, page }) => {
  await app.startWith({ top: {} });
  await app.open();
  await zoomIn(app);
  const { x, y } = await app.mapCentre();
  await page.mouse.click(x, y);
  await expect(app.results).toContainText('This spot, about 5 km²');
  for (let i = 0; i < 2; i++) await page.getByRole('button', { name: 'Zoom out' }).click();
  await expect(status(app)).toHaveText('Zoom in for finer detail');
  await app.controls.getByRole('slider', { name: 'Summit height, to' }).fill('0.1');
  await expect(app.score()).toHaveText('0');
});

test('keeps working on whole regions when detail cannot be loaded', async ({ app, page }) => {
  await app.useData({ ...mockWorld(), fine: {} });
  await app.startWith({ top: {} });
  await app.open();
  await app.sign('Hochspitz').click();
  await expect(status(app)).toHaveText('Some detail could not be loaded');
  const { x, y } = await app.mapCentre();
  await page.mouse.move(x, y);
  await expect(app.tip).toContainText('3,200 m');
});
