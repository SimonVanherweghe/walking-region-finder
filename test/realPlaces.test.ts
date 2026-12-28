// The published files: the lists must add up to the counts on the map.
import { existsSync, readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { cellToParent, latLngToCell } from 'h3-js';
import { expect, it } from 'vitest';
import { makeDataset } from '../src/data';
import { readTile, regionOf, spotAt } from '../src/fine';
import { filesFor, pick } from '../src/places';

const D = 'public/data/';
const json = (f: string) => JSON.parse(readFileSync(D + f, 'utf8'));
const buf = (b: Uint8Array) => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer;
const d = makeDataset(buf(readFileSync(`${D}cells.bin`)), json('meta.json'), json('airports.json'), json('towns.json'), { type: 'FeatureCollection', features: [] });
const list = (cell: string, small: boolean) => {
  const p = pick(filesFor(d, cell, small).map((f) => JSON.parse(gunzipSync(readFileSync(`${D}places/${f}.bin`)).toString())), d.meta.places!.kinds, cell, small);
  return [p.filter((x) => x.group === 'hotels').length, p.filter((x) => x.group !== 'food').length, p.filter((x) => x.group === 'food').length];
};

it.each([['Antequera', 36.9956, -4.5721], ['Durbuy', 50.35, 5.45], ['Zermatt', 46.02, 7.75], ['Brussels', 50.85, 4.35], ['Lapland', 68, 20], ['Madeira', 32.75, -16.95]])('%s', (_, lat, lng) => {
  const region = latLngToCell(lat, lng, 5), i = d.ids.indexOf(region);
  expect(list(region, false)).toEqual([d.get('hotels', i), d.get('stays', i), d.get('food', i)]);
  const id = cellToParent(region, 3);
  const tile = readTile(d, id, d.ids.flatMap((c, k) => (cellToParent(c, 3) === id ? [k] : [])), buf(gunzipSync(readFileSync(`${D}fine/${id}.bin`))));
  const spot = spotAt([tile], lat, lng)!;
  expect(regionOf(spot)).toBeGreaterThanOrEqual(0);
  expect(list(tile.cells[spot.row], true)).toEqual([tile.raw.hotels[spot.row], tile.raw.stays[spot.row], tile.raw.food[spot.row]]);
});
it('has a file for every area the app can ask for', () => {
  expect([...new Set(d.ids.map((c) => cellToParent(c, 4)))].filter((c) => !existsSync(`${D}places/${c}.bin`))).toEqual([]);
});
