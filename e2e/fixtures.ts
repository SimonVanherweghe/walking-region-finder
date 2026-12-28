import { gzipSync } from 'node:zlib';
import { test as base, expect, type Locator, type Page } from '@playwright/test';
import { mockWorld, type MockWorld } from '../test/mockWorld';

export { expect };
const PIXEL = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');

export class App {
  /** Requests to other sites. They get a blank image, so tests never touch the network. */
  external: string[] = [];
  controls: Locator; results: Locator; legend: Locator; tip: Locator; signs: Locator; map: Locator;
  constructor(readonly page: Page) {
    this.controls = page.locator('.controls');
    this.results = page.locator('.results');
    this.legend = page.locator('.legend');
    this.tip = page.locator('.tip');
    this.signs = page.locator('.sign');
    this.map = page.locator('.map');
  }
  async useData(w: MockWorld) {
    const files: Record<string, unknown> = { 'meta.json': w.meta, 'airports.json': w.airports, 'towns.json': w.towns, 'geo.json': w.geo };
    await this.page.route('**/data/**', (r) => {
      const f = new URL(r.request().url()).pathname.split('/').pop()!;
      if (f === 'cells.bin') return r.fulfill({ body: Buffer.from(w.cells), contentType: 'application/octet-stream' });
      if (r.request().url().includes('/data/fine/')) {
        const t = w.fine[f.replace('.bin', '')];
        return t ? r.fulfill({ body: gzipSync(t), contentType: 'application/octet-stream' }) : r.fulfill({ status: 404 });
      }
      if (r.request().url().includes('/data/places/')) {
        const t = w.placeFiles[f.replace('.bin', '')];
        return t ? r.fulfill({ body: gzipSync(JSON.stringify(t)), contentType: 'application/octet-stream' }) : r.fulfill({ status: 404 });
      }
      if (f === 'relief.webp') return r.fulfill({ body: PIXEL, contentType: 'image/png' });
      return f in files ? r.fulfill({ json: files[f] }) : r.abort();
    });
  }
  async blockOtherSites() {
    await this.page.route((u) => u.protocol.startsWith('http') && u.hostname !== 'localhost', (r) => {
      this.external.push(r.request().url());
      return r.fulfill({ body: PIXEL, contentType: 'image/png', headers: { 'access-control-allow-origin': '*' } });
    });
  }
  /** Start with only these layers on, as if saved on an earlier visit. */
  async startWith(on: Record<string, { lo?: number; hi?: number; weight?: number; must?: boolean }>, ctx = {}) {
    const ids = ['top', 'slope', 'relief', 'temp', 'sun', 'rain', 'markloops', 'pathloops', 'nodeloops', 'popden', 'bigtown', 'villages', 'hotels', 'food', 'drive'];
    const settings = Object.fromEntries(ids.map((id) => [id, id in on ? { on: true, lo: 0, hi: 1, weight: 2, must: false, ...on[id] } : { on: false }]));
    const saved = JSON.stringify({ settings, ctx: { months: [6], airlines: [], origins: [], minDestinations: 5, ...ctx } });
    await this.page.addInitScript((s) => { if (!localStorage.getItem('walking-region-finder-1')) localStorage.setItem('walking-region-finder-1', s); }, saved);
  }
  async open() {
    await this.page.goto('./');
    await this.ready();
  }
  async ready() { await expect(this.page.getByText('Loading regions')).toBeHidden(); }
  switch(name: string) { return this.controls.getByRole('switch', { name, exact: true }); }
  layer(name: string) { return this.controls.locator('.layer').filter({ has: this.page.getByRole('switch', { name, exact: true }) }); }
  async toggle(name: string) { await this.layer(name).locator('.switch').click(); }
  sign(name: string) { return this.signs.filter({ hasText: name }); }
  async mapCentre() {
    const b = (await this.map.boundingBox())!;
    return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
  }
  score() { return this.results.locator('.score b'); }
}

/** `app` runs on the mock world. A test fails when the page throws. */
export const test = base.extend<{ app: App }>({
  app: async ({ page }, use) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.emulateMedia({ reducedMotion: 'reduce', colorScheme: 'light' });
    const app = new App(page);
    await app.useData(mockWorld());
    await app.blockOtherSites();
    await use(app);
    expect(errors, 'errors thrown by the page').toEqual([]);
  },
});
