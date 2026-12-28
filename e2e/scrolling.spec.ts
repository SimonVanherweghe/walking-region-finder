import { test, expect, type Page } from '@playwright/test';

const pageScroll = (page: Page) => page.evaluate(() => {
  const app = document.querySelector('.app')!;
  return [window.scrollY, document.body.scrollTop, document.querySelector('#app')!.scrollTop, app.scrollTop, app.getBoundingClientRect().top];
});
const still = [0, 0, 0, 0, 0];

// Desktop, and the narrower layout with the results below the map.
for (const viewport of [{ width: 1280, height: 720 }, { width: 900, height: 700 }]) {
  test.describe(`${viewport.width}px wide`, () => {
    test.use({ viewport });

    test.beforeEach(async ({ page }) => {
      await page.goto('./');
      await expect(page.getByText('Loading regions')).toBeHidden();
      await expect(page.locator('.sign').first()).toBeVisible();
    });

    test('switching any layer leaves the page and the sidebar where they are', async ({ page }) => {
      const sidebar = page.locator('.controls');
      const switches = sidebar.getByRole('switch');
      const count = await switches.count();
      expect(count).toBeGreaterThan(5);
      for (let i = 0; i < count; i++) {
        const label = sidebar.locator('.switch').nth(i);
        await label.scrollIntoViewIfNeeded();
        const was = await switches.nth(i).isChecked();
        const top = (await label.boundingBox())!.y;
        await label.click();
        await expect(switches.nth(i)).toBeChecked({ checked: !was });
        expect(await pageScroll(page), `page after switch ${i}`).toEqual(still);
        // Near the end of the list, closing a layer shortens the sidebar, which may move it.
        if (!was) expect(Math.abs((await label.boundingBox())!.y - top), `sidebar after switch ${i}`).toBeLessThan(2);
      }
    });

    test('nothing sticks out below the window', async ({ page }) => {
      const [content, window] = await page.evaluate(() => [document.documentElement.scrollHeight, innerHeight]);
      expect(content).toBe(window);
    });

    test('the wheel scrolls the sidebar and never the page', async ({ page }) => {
      const sidebar = page.locator('.controls');
      await sidebar.hover();
      await page.mouse.wheel(0, 400);
      await expect.poll(() => sidebar.evaluate((e) => e.scrollTop)).toBeGreaterThan(0);
      // On past the end of the sidebar, and over the heading, which does not scroll itself.
      await page.mouse.wheel(0, 20000);
      await page.mouse.wheel(0, 2000);
      await page.locator('h1').hover();
      await page.mouse.wheel(0, 2000);
      await page.waitForTimeout(300);
      expect(await pageScroll(page)).toEqual(still);
    });
  });
}
