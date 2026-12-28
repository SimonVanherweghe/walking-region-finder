import { expect, test, type App } from './fixtures';

/** Colour in the middle of the map, where the opened region is, between the hotel dots and the outline. */
async function colour(app: App) {
  const { x, y } = await app.mapCentre();
  const png = (await app.page.screenshot({ clip: { x: x + 17, y: y + 8, width: 4, height: 4 } })).toString('base64');
  return app.page.evaluate(async (b64) => {
    const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
    const c = new OffscreenCanvas(4, 4).getContext('2d')!;
    c.drawImage(await createImageBitmap(new Blob([bytes])), 0, 0);
    const [r, g] = c.getImageData(2, 2, 1, 1).data;
    return g > r + 20 ? 'teal' : r > g + 20 ? 'red' : 'neutral';
  }, png);
}

test('a region opens from the list with its details', async ({ app }) => {
  await app.startWith({ top: {}, drive: {} });
  await app.open();
  await app.sign('Hochspitz').click();
  const r = app.results;
  await expect(r.getByRole('heading', { name: 'Hochspitz' })).toBeVisible();
  await expect(app.score()).toHaveText('100');
  await expect(r.locator('.rows li', { hasText: 'Summit height' })).toContainText('3,200 m');
  await expect(r.locator('.rows li', { hasText: 'Hotels' })).toContainText('off');
  await expect(r.locator('.air')).toHaveCount(1);
  await expect(r.locator('.air')).toContainText('1 h 10');
  await expect(r.locator('dl')).toContainText('Hochspitz (30,000)');
  await expect(r.getByRole('link', { name: 'OpenStreetMap' })).toHaveAttribute('href', /#map=11\/46\.\d+\/[78]\.\d+$/);
  await r.getByRole('button', { name: 'Back to list' }).click();
  await expect(r.getByRole('heading', { name: 'Best matches' })).toBeVisible();
});

test('a region without airports says so', async ({ app }) => {
  await app.startWith({ popden: { hi: 0.2 } });
  await app.open();
  await app.sign('Stillvik').click();
  await expect(app.results).toContainText('No airport within a 4-hour drive');
  await expect(app.results.locator('.rows li', { hasText: 'Drive from the airport' })).toContainText('none in 4 h');
});

test('hovering shows a summary, clicking opens the region, empty map does neither', async ({ app, page }) => {
  await app.startWith({ top: {} });
  await app.open();
  await app.sign('Hochspitz').click();
  await app.results.getByRole('button', { name: 'Back to list' }).click();
  const { x, y } = await app.mapCentre();
  await page.mouse.move(x, y);
  await expect(app.tip).toContainText('Hochspitz, Switzerland');
  await expect(app.tip).toContainText('Match 100');
  await expect(app.tip).toContainText('3,500 m'); // zoomed in, so the small hexagon at the summit
  await page.mouse.move(x - 250, y);
  await expect(app.tip).toHaveCount(0);
  await page.mouse.click(x - 250, y);
  await expect(app.results.getByRole('heading', { name: 'Best matches' })).toBeVisible();
  await page.mouse.click(x, y);
  await expect(app.results.getByRole('heading', { name: 'Hochspitz' })).toBeVisible();
});

test('the heatmap turns from teal to red when a region stops matching', async ({ app }) => {
  await app.startWith({ top: { lo: 0.5 } });
  await app.open();
  await app.sign('Hochspitz').click();
  await expect.poll(() => colour(app)).toBe('teal');
  await app.legend.getByLabel('Hexagons').check();
  await expect.poll(() => colour(app)).toBe('teal');
  await app.controls.getByRole('slider', { name: 'Summit height, from' }).fill('0');
  await app.controls.getByRole('slider', { name: 'Summit height, to' }).fill('0.1');
  await expect(app.score()).toHaveText('0');
  await expect.poll(() => colour(app)).toBe('red');
});

test('other sites are only contacted for the topo map and trails', async ({ app }) => {
  await app.open();
  await expect(app.signs.first()).toBeVisible();
  expect(app.external).toEqual([]);
  await app.legend.getByLabel('Topo map').check();
  await expect.poll(() => app.external.some((u) => u.includes('opentopomap.org'))).toBe(true);
  expect(app.external.some((u) => u.includes('waymarkedtrails'))).toBe(false);
  await app.legend.getByLabel('Trails').check();
  await expect.poll(() => app.external.some((u) => u.includes('waymarkedtrails.org'))).toBe(true);
});

test('the Komoot link follows the map, and is only there once zoomed in', async ({ app, page }) => {
  await app.startWith({ top: {} });
  await app.open();
  const link = page.getByRole('link', { name: 'Hikes in this view on Komoot' });
  await expect(link).toHaveCount(0);
  await app.sign('Hochspitz').click();
  await expect(link).toHaveAttribute('href', /^https:\/\/www\.komoot\.com\/discover\/Location\/@46\.\d+,[78]\.\d+\/tours\?sport=hike&map=true&max_distance=\d+&pageNumber=1$/);
  const before = (await link.getAttribute('href'))!, metres = (u: string) => Number(new URL(u).searchParams.get('max_distance'));
  await page.getByRole('button', { name: 'Zoom in' }).click();
  await expect.poll(async () => metres((await link.getAttribute('href'))!) / metres(before)).toBeCloseTo(0.5, 1);
});
