import { cellToLatLng } from 'h3-js';
import { describe, expect, it } from 'vitest';
import { CELLS_PER_PLACE, PLACES, mockWorld } from '../test/mockWorld';
import { PRESETS, byId, combine, hm, toUnit, type Context } from './criteria';
import { makeDataset } from './data';
import { rampColor, rampInk, rampTexture } from './ramp';
import { neighbours, topRegions } from './regions';

const w = mockWorld();
const d = makeDataset(w.cells.buffer, w.meta, w.airports, w.towns, w.geo);
const keys = Object.keys(PLACES) as (keyof typeof PLACES)[];
const centre = (k: keyof typeof PLACES) => keys.indexOf(k) * CELLS_PER_PLACE;
const ctx = (o: Partial<Context> = {}): Context => ({ months: [6], airlines: [], origins: [], minDestinations: 5, ...o });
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
