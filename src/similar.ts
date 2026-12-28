import { byId } from './criteria';

/**
 * How much each layer counts when two regions are compared, and the difference at which they stop being alike:
 * an amount on even sliders, a factor (5 = five times as many) on logarithmic ones.
 */
export const ALIKE: Record<string, { weight: number; apart: number }> = {
  top: { weight: 1.5, apart: 900 }, slope: { weight: 2.5, apart: 8 }, relief: { weight: 1.5, apart: 800 },
  temp: { weight: 3, apart: 6 }, sun: { weight: 1.5, apart: 3 }, rain: { weight: 2, apart: 6 },
  markloops: { weight: 1, apart: 8 }, pathloops: { weight: 2.5, apart: 5 }, nodeloops: { weight: 0.5, apart: 8 },
  popden: { weight: 1.5, apart: 6 }, villages: { weight: 2, apart: 4 }, bigtown: { weight: 0.5, apart: 12 },
  hotels: { weight: 1.5, apart: 6 }, food: { weight: 1, apart: 8 }, drive: { weight: 1, apart: 120 },
};
export const ALIKE_IDS = Object.keys(ALIKE);
/** The layers that say most about a region, for the tooltip. */
export const MAIN = [...ALIKE_IDS].sort((a, b) => ALIKE[b].weight - ALIKE[a].weight).slice(0, 6);
const TOTAL = ALIKE_IDS.reduce((t, k) => t + ALIKE[k].weight, 0);
const width = Object.fromEntries(ALIKE_IDS.map((k) => {
  const c = byId[k];
  return [k, c.curve === 'log' ? Math.log(ALIKE[k].apart) / Math.log1p(c.max) : ALIKE[k].apart / (c.max - c.min)];
}));

/** 1 when two slider positions of a layer are equal, 0 from `apart` on. NaN (no airport) is only like NaN. */
export function alike(id: string, a: number, b: number): number {
  if (Number.isNaN(a) || Number.isNaN(b)) return Number.isNaN(a) && Number.isNaN(b) ? 1 : 0;
  return Math.max(0, 1 - Math.abs(a - b) / width[id]);
}

/** Similarity 0..1 of every cell to the reference, from slider positions per layer. */
export function similarity(count: number, units: Record<string, ArrayLike<number>>, ref: Record<string, number>): Float32Array {
  const out = new Float32Array(count);
  for (const k of ALIKE_IDS) {
    const w = ALIKE[k].weight / TOTAL, u = units[k], r = ref[k];
    for (let i = 0; i < count; i++) out[i] += w * alike(k, u[i], r);
  }
  return out;
}
