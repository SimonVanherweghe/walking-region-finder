import { describe, expect, it } from 'vitest';
import { CRITERIA, PRESETS, byId, combine, driveMinutes, fromUnit, matchAirports, matchUnit, toUnit, type Context } from './criteria';
import type { Dataset } from './data';

const setting = (o = {}) => ({ on: true, lo: 0.4, hi: 0.6, weight: 2 as const, must: false, ...o });

describe('matching', () => {
  it('is 1 inside the range and fades to 0 outside', () => {
    expect(matchUnit(0.5, 0.4, 0.6)).toBe(1);
    expect(matchUnit(0.725, 0.4, 0.6)).toBeCloseTo(0.5);
    expect(matchUnit(0.9, 0.4, 0.6)).toBe(0);
    expect(matchUnit(NaN, 0, 1)).toBe(0);
  });
  it('slider positions round-trip for every layer', () => {
    for (const c of CRITERIA) for (const x of [0, 0.3, 1]) expect(toUnit(c, fromUnit(c, x))).toBeCloseTo(x, 6);
  });
  it('weights layers and excludes missed must-haves', () => {
    const a = new Float32Array([0.5, 0.5, 0]), b = new Float32Array([0.5, 0, 0.5]);
    const s = combine(3, [{ units: a, s: setting({ weight: 3, must: true }) }, { units: b, s: setting({ weight: 1 }) }]);
    expect(s[0]).toBeCloseTo(1);
    expect(s[1]).toBeCloseTo(0.75);
    expect(s[2]).toBe(-1);
  });
  it('gives no score when nothing is on', () => expect([...combine(2, [])]).toEqual([-1, -1]));
  it('presets only use known layers with ordered ranges', () => {
    for (const p of PRESETS) for (const [k, s] of Object.entries(p.settings)) { expect(byId[k]).toBeDefined(); expect(s.lo).toBeLessThan(s.hi); }
  });
});

describe('flights', () => {
  // airports: 0 = A (airline 0 to 2), 1 = B (airline 1 to 2 and 0 to 3); 2 and 3 are origins only
  const d = {
    count: 2,
    airports: { covered: 2, routes: [[[2, 0]], [[2, 1], [3, 0]]] },
    raw: { apoff: Uint32Array.of(0, 2, 2), apidx: Uint16Array.of(0, 1), apmin: Uint8Array.of(30, 80) },
  } as unknown as Dataset;
  const ctx = (o: Partial<Context>): Context => ({ months: [0], airlines: [], origins: [], minDestinations: 1, onlyHotels: true, ...o });

  it('takes the nearest airport without filters', () => expect(driveMinutes(d, ctx({}))[0]).toBe(30));
  it('needs airline and origin on the same route', () => {
    expect([...matchAirports(d, ctx({ airlines: [1], origins: [2] }))]).toEqual([0, 1]);
    expect([...matchAirports(d, ctx({ airlines: [0], origins: [2] }))]).toEqual([1, 0]);
    expect(driveMinutes(d, ctx({ airlines: [1], origins: [2] }))[0]).toBe(80);
  });
  it('skips small airports and marks unreachable regions as unknown', () => {
    expect(driveMinutes(d, ctx({ minDestinations: 2 }))[0]).toBe(80);
    expect(driveMinutes(d, ctx({}))[1]).toBeNaN();
  });
});
