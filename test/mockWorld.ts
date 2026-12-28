// A tiny fictional Europe in the same file format as public/data.
// Five regions of seven hexagons; each one is the perfect match for one of the presets.
import { cellToChildren, cellToLatLng, cellToParent, gridDisk, latLngToCell } from 'h3-js';

export interface Place {
  name: string; country: string; lat: number; lng: number;
  top: number; slope: number; relief: number;
  /** June to August. Spring and autumn are 6 °C cooler, winter is 12 °C cooler. */
  temp: number; sun: number; rain: number;
  markloops: number; pathloops: number; nodeloops: number;
  popden: number; bigtown: number; hotels: number; food: number; villages: number;
  /** [airport, minutes], nearest first */
  drive: [number, number][];
}

export const PLACES: Record<'hills' | 'alpine' | 'winter' | 'flat' | 'quiet', Place> = {
  hills: { name: 'Heuvelberg', country: 'Belgium', lat: 50.2, lng: 6, top: 700, slope: 8, relief: 400, temp: 20, sun: 8, rain: 8, markloops: 40, pathloops: 300, nodeloops: 30, popden: 60, bigtown: 40000, hotels: 50, food: 90, villages: 12, drive: [[2, 20], [0, 40], [1, 200]] },
  alpine: { name: 'Hochspitz', country: 'Switzerland', lat: 46.6, lng: 8, top: 3200, slope: 24, relief: 1800, temp: 10, sun: 6, rain: 12, markloops: 60, pathloops: 200, nodeloops: 0, popden: 30, bigtown: 30000, hotels: 80, food: 100, villages: 6, drive: [[1, 70]] },
  winter: { name: 'Costa Mocka', country: 'Spain', lat: 37, lng: -4, top: 900, slope: 14, relief: 700, temp: 27, sun: 10, rain: 2, markloops: 5, pathloops: 100, nodeloops: 0, popden: 200, bigtown: 500000, hotels: 200, food: 800, villages: 4, drive: [[3, 30]] },
  flat: { name: 'Vlakwijk', country: 'Netherlands', lat: 52.4, lng: 6, top: 40, slope: 1, relief: 20, temp: 20, sun: 7, rain: 8, markloops: 80, pathloops: 500, nodeloops: 70, popden: 400, bigtown: 150000, hotels: 20, food: 200, villages: 15, drive: [[0, 60]] },
  quiet: { name: 'Stillvik', country: 'Norway', lat: 61.5, lng: 9, top: 1500, slope: 12, relief: 900, temp: 14, sun: 6, rain: 12, markloops: 1, pathloops: 80, nodeloops: 0, popden: 3, bigtown: 4000, hotels: 3, food: 2, villages: 1, drive: [] },
};
/** B&Bs and such on top of the hotels of every place. */
export const MORE_STAYS = 20;
export const CELLS_PER_PLACE = 7;

// 0-3 have drive times, 4-8 are only places to leave from. ZZS has a single destination.
const airports = {
  covered: 4,
  iata: ['ZZH', 'ZZA', 'ZZS', 'ZZC', 'ZO1', 'ZO2', 'ZO3', 'ZO4', 'ZO5'],
  name: ['Heuvel Airport', 'Alpen Airport', 'Small Strip', 'Costa Airport', 'Zürimock', 'Origin Two', 'Origin Three', 'Origin Four', 'Origin Five'],
  city: ['Heuvel', 'Alpen', 'Small', 'Costa', 'Zürimock', 'Two', 'Three', 'Four', 'Five'],
  cc: ['BE', 'CH', 'BE', 'ES', 'CH', 'GB', 'GB', 'GB', 'GB'],
  x: [6.3, 8.4, 6.1, -4.3, 8.5, -1, -2, -3, -1.5],
  y: [50.5, 47, 50.3, 36.8, 47.4, 52, 53, 54, 51],
  airlines: ['Mock Air', 'Peak Wings', 'Tiny Jet'],
  routes: [
    [[4, 0], [5, 0], [6, 0], [7, 0], [8, 0]],
    [[4, 0], [5, 1], [6, 1], [7, 1], [8, 1]],
    [[4, 2]],
    [[4, 1], [5, 0], [6, 0], [7, 0], [8, 0]],
  ],
};

const SCALE: Record<string, number> = { slope: 0.01, steep: 0.5, t: 0.5, d: 0.5, s: 0.1, r: 0.125, pathkm: 0.01, pathloops: 0.1, markkm: 0.01, markloops: 0.1, nodeloops: 0.1, popden: 0.5 };
const season = (m: number) => (m >= 5 && m <= 7 ? 0 : m === 11 || m <= 1 ? 2 : 1);

export function mockWorld() {
  const places = Object.values(PLACES);
  const cells = places.flatMap((p, k) => gridDisk(latLngToCell(p.lat, p.lng, 5), 1).map((id) => ({ id, p, k })));
  const countries = places.map((p) => p.country);
  const scale: Record<string, number> = {};
  const cols: { name: string; type: 'u64' | 'u32' | 'u16' | 'u8' | 'i8'; v: number[] | bigint[] }[] = [];
  const add = (name: string, type: 'u32' | 'u16' | 'u8' | 'i8', f: (p: Place, k: number) => number, s = SCALE[name] ?? 1) => {
    scale[name] = s;
    cols.push({ name, type, v: cells.map((c) => Math.round(f(c.p, c.k) / s)) });
  };
  cols.push({ name: 'ids', type: 'u64', v: cells.map((c) => BigInt(`0x${c.id}`)) });
  add('bigtown', 'u32', (p) => p.bigtown);
  add('pop', 'u32', (p) => p.popden * 250);
  for (const k of ['top', 'relief', 'slope', 'markloops', 'pathloops', 'nodeloops', 'popden', 'hotels', 'food', 'villages'] as const) add(k, 'u16', (p) => p[k]);
  add('stays', 'u16', (p) => p.hotels + MORE_STAYS);
  add('mean', 'u16', (p) => p.top / 2);
  add('markkm', 'u16', () => 1.25);
  add('pathkm', 'u16', () => 2.5);
  add('camps', 'u16', () => 4);
  add('bigidx', 'u16', (_, k) => k);
  add('name', 'u16', (_, k) => k);
  add('country', 'u8', (_, k) => k);
  add('steep', 'u8', () => 10);
  add('land', 'u8', () => 100);
  for (let m = 0; m < 12; m++) {
    add(`t${m}`, 'i8', (p) => p.temp - 6 * season(m), SCALE.t);
    add(`d${m}`, 'i8', (p) => p.temp - 6 * season(m), SCALE.d);
    add(`s${m}`, 'u8', (p) => p.sun - 2 * season(m), SCALE.s);
    add(`r${m}`, 'u8', (p) => p.rain + season(m), SCALE.r);
  }
  const links = cells.map((c) => c.p.drive);
  const apoff = [0];
  for (const l of links) apoff.push(apoff[apoff.length - 1] + l.length);
  cols.push({ name: 'apoff', type: 'u32', v: apoff });
  cols.push({ name: 'apidx', type: 'u16', v: links.flat().map(([a]) => a) });
  cols.push({ name: 'apkm', type: 'u16', v: links.flat().map(([, min]) => min) });
  cols.push({ name: 'apmin', type: 'u8', v: links.flat().map(([, min]) => min) });

  // Widest types first keeps every column aligned.
  const size = { u64: 8, u32: 4, u16: 2, u8: 1, i8: 1 };
  cols.sort((a, b) => size[b.type] - size[a.type]);
  const columns: Record<string, [number, number, string]> = {};
  let at = 0;
  for (const c of cols) { columns[c.name] = [at, c.v.length, c.type]; at += c.v.length * size[c.type]; }
  const cellsBin = new Uint8Array(at);
  for (const c of cols) {
    const o = columns[c.name][0], b = cellsBin.buffer;
    if (c.type === 'u64') new BigUint64Array(b, o, c.v.length).set(c.v as bigint[]);
    else new { u32: Uint32Array, u16: Uint16Array, u8: Uint8Array, i8: Int8Array }[c.type](b, o, c.v.length).set(c.v as number[]);
  }
  // Detail: 49 cells per region. The 7 in the middle are 300 m higher, 0.6 °C cooler and 10 minutes further.
  const fineCols: [string, 'u32' | 'u16' | 'u8', number][] = [['bigtown', 'u32', 1], ...(['top', 'mean', 'relief', 'slope', 'markloops', 'pathloops', 'nodeloops', 'popden', 'hotels', 'stays', 'food', 'villages'] as const).map((n) => [n, 'u16', SCALE[n] ?? 1] as [string, 'u16', number]), ['land', 'u8', 1]];
  const fine: Record<string, Uint8Array> = {};
  for (const tile of new Set(cells.map((c) => cellToParent(c.id, 3)))) {
    const inside = cells.filter((c) => cellToParent(c.id, 3) === tile);
    const parts: Uint8Array[] = fineCols.map(([n, type, s]) => {
      const v = inside.flatMap(({ p }) => Array.from({ length: 49 }, (_, k) => {
        const middle = k < 7;
        const x = n === 'land' ? 100 : n === 'mean' ? p.top / 2 + (middle ? 100 : 0) : n === 'top' ? p.top + (middle ? 300 : 0) : n === 'stays' ? p.hotels + MORE_STAYS : p[n as 'slope'];
        return Math.round(x / s);
      }));
      return new Uint8Array(new { u32: Uint32Array, u16: Uint16Array, u8: Uint8Array }[type](v).buffer);
    });
    for (const { p } of inside) for (const [, min] of p.drive) parts.push(Uint8Array.from({ length: 49 }, (_, k) => min + (k < 7 ? 10 : 0)));
    const all = new Uint8Array(parts.reduce((n, x) => n + x.length, 0));
    let o = 0;
    for (const x of parts) { all.set(x, o); o += x.length; }
    fine[tile] = all;
  }
  // The hotels and restaurants of the middle region of each place, spread over its 7 middle hexagons.
  const placeFiles: Record<string, { n: string[]; k: number[]; x: number[]; y: number[] }> = {};
  for (const { id } of cells) placeFiles[cellToParent(id, 4)] ??= { n: [], k: [], x: [], y: [] };
  for (const p of places) {
    const spots = cellToChildren(latLngToCell(p.lat, p.lng, 5), 7).sort().slice(0, 7);
    for (const [kind, count, word] of [[0, p.hotels, 'Hotel'], [2, MORE_STAYS, 'Pension'], [1, p.food, 'Café']] as const) for (let j = 0; j < count; j++) {
      const c = spots[j % 7], f = placeFiles[cellToParent(c, 4)], [y, x] = cellToLatLng(c);
      f.n.push(`${word} ${p.name} ${j + 1}`); f.k.push(kind); f.x.push(Math.round(x * 1e4)); f.y.push(Math.round(y * 1e4));
    }
  }
  return {
    fine,
    placeFiles,
    meta: { places: { kinds: [['Hotel', 'hotels'], ['Restaurant', 'food'], ['Bed and breakfast', 'stays']] as [string, 'hotels' | 'stays' | 'food'][] },  fine: { columns: fineCols as [string, string, number][] }, count: cells.length, columns, scale, countries, relief: [[-31, 71], [45, 71], [45, 27], [-31, 27]] as [number, number][], released: { overture: 'mock', osm: 'mock' } },
    airports: structuredClone(airports),
    towns: { n: places.map((p) => p.name), c: 'BECHESNLNO', p: places.map((p) => p.bigtown), x: places.map((p) => p.lng), y: places.map((p) => p.lat) },
    geo: { type: 'FeatureCollection' as const, features: [] },
    cells: cellsBin,
  };
}
export type MockWorld = ReturnType<typeof mockWorld>;
