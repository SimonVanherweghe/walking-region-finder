import { cellToCenterChild, cellToLatLng, cellToParent } from 'h3-js';
import { describe, expect, it } from 'vitest';
import { CELLS_PER_PLACE, MORE_STAYS, PLACES, mockWorld } from '../test/mockWorld';
import { CRITERIA, PRESETS, byId, combine, hm, matchAirports, toUnit, type Context } from './criteria';
import { makeDataset } from './data';
import { fineValues, readTile, regionOf, spotAt } from './fine';
import { filesFor, pick } from './places';
import { rampColor, rampInk, rampTexture } from './ramp';
import { neighbours, topRegions } from './regions';
import { ALIKE_IDS, alike, similarity } from './similar';

const w = mockWorld();
const d = makeDataset(w.cells.buffer, w.meta, w.airports, w.towns, w.geo);
const keys = Object.keys(PLACES) as (keyof typeof PLACES)[];
const centre = (k: keyof typeof PLACES) => keys.indexOf(k) * CELLS_PER_PLACE;
const ctx = (o: Partial<Context> = {}): Context => ({ months: [6], airlines: [], origins: [], minDestinations: 5, onlyHotels: true, ...o });
const pos = Float32Array.from(d.ids.flatMap((id) => { const [y, x] = cellToLatLng(id); return [x, y]; }));

describe('dataset', () => {
  it('decodes names, countries and scaled values', () => {
    const i = centre('alpine');
    expect([d.placeName(i), d.country(i)]).toEqual(['Hochspitz', 'Switzerland']);
    expect(d.get('slope', i)).toBeCloseTo(24);
    expect(d.get('t0', i)).toBeCloseTo(-2);
  });
  it('averages weather over the chosen months', () => {
    const t = (months: number[]) => byId.temp.values(d, ctx({ months }))[centre('hills')];
    expect(t([6])).toBeCloseTo(20);
    expect(t([0, 6])).toBeCloseTo(14);
  });
});

it('counts hotels alone, or every place to stay', () => {
  const n = (onlyHotels: boolean) => byId.hotels.values(d, ctx({ onlyHotels }))[centre('hills')];
  expect([n(true), n(false)]).toEqual([PLACES.hills.hotels, PLACES.hills.hotels + MORE_STAYS]);
});

describe('ranking', () => {
  const near = neighbours(d.ids);
  const scoreFor = (p: (typeof PRESETS)[number]) => combine(d.count, Object.entries(p.settings).filter(([, s]) => s.on).map(([id, s]) => (
    { s, units: byId[id].values(d, ctx({ months: p.months })).map((v) => (Number.isNaN(v) ? NaN : toUnit(byId[id], v))) })));

  it('links only the hexagons that exist', () => {
    const of = (i: number) => [...near.slice(i * 6, i * 6 + 6)].filter((n) => n >= 0);
    expect(of(0)).toHaveLength(6);
    expect(of(1)).toHaveLength(3);
    for (let i = 0; i < d.count; i++) for (const n of of(i)) expect(of(n)).toContain(i);
  });
  it.each(PRESETS.map((p) => [p.id, p] as const))('%s puts its own region first', (id, p) => {
    const score = scoreFor(p), best = topRegions(d, score, near, pos);
    expect(d.placeName(best[0])).toBe(PLACES[id as keyof typeof PLACES].name);
    expect(score[best[0]]).toBeCloseTo(1);
    if (best.length > 1) expect(score[best[1]]).toBeLessThan(0.995);
  });
  it('lists one hexagon per area, up to the limit, and nothing below 50', () => {
    const all = new Float32Array(d.count).fill(0.8);
    expect(topRegions(d, all, near, pos)).toHaveLength(keys.length);
    expect(topRegions(d, all, near, pos, 2)).toHaveLength(2);
    expect(topRegions(d, all.fill(0.49), near, pos)).toEqual([]);
  });
});

describe('similar regions', () => {
  const units = Object.fromEntries(ALIKE_IDS.map((k) => [k, byId[k].values(d, ctx()).map((v) => (Number.isNaN(v) ? NaN : toUnit(byId[k], v)))]));
  const like = (k: keyof typeof PLACES) => similarity(d.count, units, Object.fromEntries(ALIKE_IDS.map((id) => [id, units[id][centre(k)]])));
  it('compares every layer', () => expect([...ALIKE_IDS].sort()).toEqual(CRITERIA.map((c) => c.id).sort()));
  it('is 1 for the region itself and lower elsewhere', () => {
    const s = like('hills');
    expect(s[centre('hills')]).toBeCloseTo(1);
    expect(s[centre('flat')]).toBeGreaterThan(s[centre('alpine')]);
    expect(s[centre('flat')]).toBeLessThan(0.8);
  });
  it('fades with the difference, by amount or by factor', () => {
    const u = (id: string, v: number) => toUnit(byId[id], v);
    expect(alike('temp', u('temp', 10), u('temp', 13))).toBeCloseTo(0.5);
    expect(alike('temp', u('temp', 10), u('temp', 18))).toBe(0);
    expect(alike('villages', u('villages', 9), u('villages', 4))).toBeCloseTo(0.5);
  });
  it('treats no airport as like no airport only', () => expect([alike('drive', NaN, NaN), alike('drive', NaN, 0.2)]).toEqual([1, 0]));
  it('leaves the region itself out of the list', () => {
    const all = new Float32Array(d.count).fill(0.8), i = centre('hills');
    expect(topRegions(d, all, neighbours(d.ids), pos, 12, 60, i).map((x) => d.placeName(x))).not.toContain('Heuvelberg');
  });
});

describe('detail', () => {
  const load = (k: keyof typeof PLACES) => {
    const id = cellToParent(d.ids[centre(k)], 3);
    const regions = d.ids.flatMap((c, i) => (cellToParent(c, 3) === id ? [i] : []));
    return readTile(d, id, regions, w.fine[id].slice().buffer);
  };
  const tile = load('hills'), spot = spotAt([tile], pos[centre('hills') * 2 + 1], pos[centre('hills') * 2])!;
  const at = (id: string, o: Partial<Context> = {}) => fineValues(d, [tile], id, byId[id].values(d, ctx(o)), matchAirports(d, ctx(o)))[spot.row];

  it('finds the small hexagon and the region it belongs to', () => expect(regionOf(spot)).toBe(centre('hills')));
  it('uses its own height, and corrects the temperature for it', () => {
    expect(at('top')).toBe(1000);
    expect(at('temp')).toBeCloseTo(19.4);
    expect(at('sun')).toBeCloseTo(8);
  });
  it('takes the nearest airport that matches', () => {
    expect(at('drive')).toBe(50);
    expect(at('drive', { minDestinations: 1 })).toBe(30);
    expect(at('drive', { airlines: [1] })).toBe(210);
  });
  it('refuses a file that does not fit', () => expect(() => readTile(d, tile.id, tile.regions, new ArrayBuffer(tile.cells.length * 25))).toThrow('does not fit'));
});

describe('places', () => {
  const list = (cell: string, small: boolean) => pick(filesFor(d, cell, small).map((f) => w.placeFiles[f]), w.meta.places.kinds, cell, small);
  const region = d.ids[centre('hills')];
  it('lists exactly what the counts say, for a region and around a small hexagon', () => {
    for (const p of [list(region, false), list(cellToCenterChild(region, 7), true)]) {
      expect(p.filter((x) => x.group === 'hotels')).toHaveLength(PLACES.hills.hotels);
      expect(p.filter((x) => x.group !== 'food')).toHaveLength(PLACES.hills.hotels + MORE_STAYS);
      expect(p.filter((x) => x.group === 'food')).toHaveLength(PLACES.hills.food);
    }
  });
  it('sorts by distance and knows what is inside the hexagon', () => {
    const p = list(cellToCenterChild(region, 7), true);
    expect(p[0].here).toBe(true);
    expect(p.filter((x) => x.here && x.group === 'hotels')).toHaveLength(8);
    for (let i = 1; i < p.length; i++) expect(p[i].km).toBeGreaterThanOrEqual(p[i - 1].km);
  });
});

describe('formatting', () => {
  it.each([[59, '59 min'], [60, '1 h 00'], [119.6, '2 h 00'], [125, '2 h 05']])('%s minutes reads as %s', (min, text) => expect(hm(min)).toBe(text));
  it('shortens town sizes', () => expect([900, 40000, 2.5e6].map(byId.bigtown.format)).toEqual(['900', '40k', '2.5M']));
  it('runs from red to teal and stays inside the ramp', () => {
    expect(rampColor(-1)).toBe(rampColor(0));
    expect(rampColor(2)).toBe(rampColor(1));
    expect(rampColor(0)).toBe('rgb(163 22 43)');
    expect(rampColor(1)).toBe('rgb(4 90 87)');
    expect([0, 0.66, 1].map(rampInk)).toEqual(['#fff', '#17190f', '#fff']);
    expect(rampTexture()).toHaveLength(1024);
  });
});
