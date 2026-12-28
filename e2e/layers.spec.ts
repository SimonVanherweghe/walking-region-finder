import { PLACES } from '../test/mockWorld';
import { expect, test } from './fixtures';

const PRESETS = [
  ['Rolling hills', PLACES.hills], ['High mountains', PLACES.alpine], ['Winter sun', PLACES.winter],
  ['Flat and easy', PLACES.flat], ['Far from the crowds', PLACES.quiet],
] as const;

test('every preset ranks its matching region first', async ({ app }) => {
  await app.open();
  for (const [label, place] of PRESETS) {
    const button = app.controls.getByRole('button', { name: label });
    await button.click();
    await expect(button).toHaveAttribute('aria-pressed', 'true');
    await expect(app.signs.first()).toContainText(place.name);
    await expect(app.signs.first()).toContainText(place.country);
    await expect(app.signs.first().locator('strong')).toHaveText('100');
  }
});

test('changing a preset deselects it, and undoing the change selects it again', async ({ app }) => {
  await app.open();
  const preset = app.controls.getByRole('button', { name: 'Rolling hills' });
  await expect(preset).toHaveAttribute('aria-pressed', 'true');
  await app.toggle('Restaurants');
  await expect(preset).toHaveAttribute('aria-pressed', 'false');
  await app.toggle('Restaurants');
  await expect(preset).toHaveAttribute('aria-pressed', 'true');
});

test('the legend counts layers, and no layers means no matches', async ({ app }) => {
  await app.startWith({ top: {}, hotels: {} });
  await app.open();
  await expect(app.legend).toContainText('2 layers combined');
  await app.toggle('Hotels');
  await expect(app.legend).toContainText('1 layer combined');
  await app.toggle('Summit height');
  await expect(app.legend).toContainText('Switch on a layer to start');
  await expect(app.results).toContainText('Switch on at least one layer.');
  await expect(app.signs).toHaveCount(0);
});

test('moving a slider changes the range and the matches', async ({ app }) => {
  await app.startWith({ top: {} });
  await app.open();
  await expect(app.layer('Summit height').locator('.range')).toHaveText('any');
  await expect(app.signs).toHaveCount(5);
  const from = app.controls.getByRole('slider', { name: 'Summit height, from' });
  await from.fill('0.8');
  await expect(app.layer('Summit height').locator('.range')).toHaveText('2,800 m or more');
  await expect(from).toHaveAttribute('aria-valuetext', '2,800 m');
  await expect(app.signs).toHaveCount(1);
  await expect(app.sign('Hochspitz')).toBeVisible();
});

test('slider handles cannot cross', async ({ app }) => {
  await app.startWith({ top: { lo: 0.2, hi: 0.4 } });
  await app.open();
  const from = app.controls.getByRole('slider', { name: 'Summit height, from' }), to = app.controls.getByRole('slider', { name: 'Summit height, to' });
  await from.fill('0.9');
  await expect(from).toHaveValue('0.4');
  await from.fill('0.3');
  await to.fill('0.1');
  await expect(to).toHaveValue('0.3');
});

test('weight shifts the balance between two layers', async ({ app }) => {
  // Vlakwijk is fully right on height and fully wrong on hotels.
  await app.startWith({ top: { hi: 0.1 }, hotels: { lo: 0.9 } });
  await app.open();
  await app.sign('Vlakwijk').click();
  await expect(app.score()).toHaveText('50');
  await app.layer('Summit height').getByLabel('Weight').selectOption('High');
  await expect(app.score()).toHaveText('60');
  await app.layer('Summit height').getByLabel('Weight').selectOption('Low');
  await expect(app.score()).toHaveText('33');
});

test('a must-have rules out regions that miss it', async ({ app }) => {
  await app.startWith({ top: { hi: 0.1 }, hotels: {} });
  await app.open();
  await app.sign('Hochspitz').click();
  await expect(app.score()).toHaveText('50');
  await app.layer('Summit height').getByLabel('Must have').check();
  await expect(app.results).toContainText('Ruled out by one of your must-haves.');
  await app.results.getByRole('button', { name: 'Back to list' }).click();
  await expect(app.signs).toHaveCount(1);
  await expect(app.sign('Vlakwijk')).toBeVisible();
});

test('says so when nothing matches', async ({ app }) => {
  await app.startWith({ top: { lo: 0.99, must: true }, slope: { hi: 0.01, must: true } });
  await app.open();
  await expect(app.results).toContainText('Nothing scores 50 or more');
});

test('one layer can be shown alone', async ({ app }) => {
  await app.startWith({ top: {}, hotels: {} });
  await app.open();
  await app.layer('Hotels').getByRole('button', { name: 'Show alone' }).click();
  await expect(app.legend).toContainText('Hotels only');
  await app.layer('Hotels').getByRole('button', { name: 'Show all' }).click();
  await expect(app.legend).toContainText('2 layers combined');
  await app.layer('Hotels').getByRole('button', { name: 'Show alone' }).click();
  await app.toggle('Hotels');
  await expect(app.legend).toContainText('1 layer combined');
});

test('months change the weather, and one always stays selected', async ({ app }) => {
  await app.startWith({ temp: {} });
  await app.open();
  const month = (name: string) => app.controls.getByRole('button', { name, exact: true });
  await app.sign('Heuvelberg').click();
  const temperature = app.results.locator('figcaption', { hasText: 'Temperature' });
  await expect(temperature).toContainText('20 °C');
  await month('Jul').click();
  await expect(month('Jul')).toHaveAttribute('aria-pressed', 'true');
  await month('Jan').click();
  await expect(temperature).toContainText('14 °C');
  await month('Jul').click();
  await expect(temperature).toContainText('8 °C');
});
