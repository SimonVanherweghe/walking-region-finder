import type { Dataset } from './data';

export type Group = 'Mountains' | 'Weather' | 'Walking network' | 'Towns' | 'Stay and eat' | 'Getting there';

export interface Criterion {
  id: string;
  group: Group;
  label: string;
  help: string;
  /** Slider domain, in real units. Values beyond the ends count as "or more" / "or less". */
  min: number;
  max: number;
  /** Zoomed in, the value covers this wider area instead of the small hexagon alone. */
  near?: string;
  /** `log` gives small numbers more room on the slider. */
  curve: 'linear' | 'log';
  format(v: number): string;
  /** Real value for every cell. NaN means "unknown / not reachable". */
  values(d: Dataset, ctx: Context): Float32Array;
  /** Which part of the context the values depend on, for caching. */
  needs?: 'months' | 'airports' | 'stays';
}

export interface Context {
  /** 0 = January */
  months: number[];
  airlines: number[];
  origins: number[];
  /** Count hotels only, or also B&Bs, guest houses, holiday homes and hostels. */
  onlyHotels: boolean;
  /** Ignore airports with fewer destinations than this. */
  minDestinations: number;
}

export interface Setting { on: boolean; lo: number; hi: number; weight: 1 | 2 | 3; must: boolean }
export type Settings = Record<string, Setting>;

const col = (name: string) => (d: Dataset) => {
  const s = d.meta.scale[name];
  return Float32Array.from(d.raw[name], (v) => v * s);
};
const monthly = (prefix: string) => (d: Dataset, c: Context) => {
  const out = new Float32Array(d.count);
  const s = d.meta.scale[prefix + '0'] / c.months.length;
  for (const m of c.months) {
    const a = d.raw[prefix + m];
    for (let i = 0; i < out.length; i++) out[i] += a[i] * s;
  }
  return out;
};
export const int = (v: number) => Math.round(v).toLocaleString('en-GB');
const sig = (v: number) => (v >= 10 ? int(v) : v.toFixed(1));
export const hm = (min: number) => (min < 60 ? `${Math.round(min)} min` : `${Math.floor(Math.round(min) / 60)} h ${String(Math.round(min) % 60).padStart(2, '0')}`);

export const CRITERIA: Criterion[] = [
  { id: 'top', group: 'Mountains', label: 'Summit height', help: 'Altitude of the highest ground in the region (99th percentile).', min: 0, max: 3500, curve: 'linear', format: (v) => `${int(v)} m`, values: col('top') },
  { id: 'slope', group: 'Mountains', label: 'Steepness', help: 'Average slope of the terrain. 2° is gently rolling, 10° is hilly, 20° and up is alpine.', min: 0, max: 35, curve: 'linear', format: (v) => `${v.toFixed(v < 10 ? 1 : 0)}°`, values: col('slope') },
  { id: 'relief', group: 'Mountains', label: 'Valley-to-summit climb', help: 'Height difference between the valley floors and the summits.', near: 'within 9 km', min: 0, max: 2500, curve: 'linear', format: (v) => `${int(v)} m`, values: col('relief') },
  { id: 'temp', group: 'Weather', label: 'Average temperature', help: 'Day-and-night average over the months you picked, at the region’s mean altitude.', min: -10, max: 32, curve: 'linear', format: (v) => `${v.toFixed(0)} °C`, values: monthly('t'), needs: 'months' },
  { id: 'sun', group: 'Weather', label: 'Sun hours per day', help: 'Estimated from day length and average daytime cloud cover.', min: 0, max: 14, curve: 'linear', format: (v) => `${v.toFixed(1)} h`, values: monthly('s'), needs: 'months' },
  { id: 'rain', group: 'Weather', label: 'Rain days per month', help: 'Days with at least 1 mm of rain or snow.', min: 0, max: 25, curve: 'linear', format: (v) => v.toFixed(0), values: monthly('r'), needs: 'months' },
  { id: 'markloops', group: 'Walking network', label: 'Marked-trail loops', help: 'Independent loops you can close using waymarked hiking routes, per 100 km². A single long-distance trail scores 0, however long it is.', min: 0, max: 300, curve: 'log', format: (v) => sig(v), values: col('markloops') },
  { id: 'pathloops', group: 'Walking network', label: 'Loops on all paths', help: 'The same loop count on every path and track outside built-up areas, waymarked or not, per 100 km².', min: 0, max: 2000, curve: 'log', format: (v) => sig(v), values: col('pathloops') },
  { id: 'nodeloops', group: 'Walking network', label: 'Numbered-node loops', help: 'Loops on node networks such as the Belgian and Dutch “wandelknooppunten”, per 100 km².', min: 0, max: 200, curve: 'log', format: (v) => sig(v), values: col('nodeloops') },
  { id: 'popden', group: 'Towns', label: 'People per km²', help: 'How busy or empty the region itself is.', min: 0, max: 5000, curve: 'log', format: (v) => sig(v), values: col('popden') },
  { id: 'bigtown', group: 'Towns', label: 'Biggest town within 25 km', help: 'Population of the largest town or city within 25 km of the region’s centre.', min: 0, max: 3_000_000, curve: 'log', format: (v) => (v >= 1e6 ? `${(v / 1e6).toFixed(1)}M` : v >= 1000 ? `${int(v / 1000)}k` : int(v)), values: col('bigtown') },
  { id: 'villages', group: 'Towns', label: 'Villages and hamlets', help: 'Separate settlements of 100 to 12,000 people in the region. Many of them make it easy to walk from village to village. Zoomed in: within 9 km of the hexagon.', near: 'within 9 km', min: 0, max: 80, curve: 'log', format: int, values: col('villages') },
  { id: 'hotels', group: 'Stay and eat', label: 'Hotels', help: 'Places to sleep in the region. Zoomed in: within 9 km of the hexagon.', near: 'within 9 km', min: 0, max: 500, curve: 'log', format: int, values: (d, c) => col(stayColumn(c))(d), needs: 'stays' },
  { id: 'food', group: 'Stay and eat', label: 'Restaurants', help: 'Restaurants, cafés and bars that serve food, in the region. Zoomed in: within 9 km of the hexagon.', near: 'within 9 km', min: 0, max: 2000, curve: 'log', format: int, values: col('food') },
  { id: 'drive', group: 'Getting there', label: 'Drive from the airport', help: 'Drive time from the nearest airport that matches your flight filters. Estimated without traffic.', min: 0, max: 240, curve: 'linear', format: hm, values: driveMinutes, needs: 'airports' },
];
/** The hotel layer has two columns: hotels alone, and every place to stay. */
export const stayColumn = (c: { onlyHotels: boolean }) => (c.onlyHotels ? 'hotels' : 'stays');
export const labelOf = (c: Criterion, ctx: { onlyHotels: boolean }) => (c.id === 'hotels' && !ctx.onlyHotels ? 'Places to stay' : c.label);
export const byId = Object.fromEntries(CRITERIA.map((c) => [c.id, c])) as Record<string, Criterion>;

/** Slider position 0..1 for a value, and back. */
export function toUnit(c: Criterion, v: number): number {
  const x = c.curve === 'log' ? Math.log1p(Math.max(v, 0)) / Math.log1p(c.max) : (v - c.min) / (c.max - c.min);
  return Math.min(1, Math.max(0, x));
}
export function fromUnit(c: Criterion, x: number): number {
  return c.curve === 'log' ? Math.expm1(x * Math.log1p(c.max)) : c.min + x * (c.max - c.min);
}

/** Airports that satisfy the filters, or null when nothing is filtered. `via` lists the matching airlines. */
export function matchAirports(d: Dataset, c: Context): Uint8Array {
  const { routes, covered } = d.airports;
  const ok = new Uint8Array(covered);
  for (let a = 0; a < covered; a++) {
    if (routes[a].length < c.minDestinations) continue;
    ok[a] = !c.airlines.length && !c.origins.length ? 1 : +routes[a].some((r) => routeMatches(r, c));
    // The airport you leave from is not somewhere you fly to.
    if (c.origins.includes(a)) ok[a] = 0;
  }
  return ok;
}
export function routeMatches(route: number[], c: Context): boolean {
  if (c.origins.length && !c.origins.includes(route[0])) return false;
  if (!c.airlines.length) return true;
  for (let k = 1; k < route.length; k++) if (c.airlines.includes(route[k])) return true;
  return false;
}

export function driveMinutes(d: Dataset, c: Context): Float32Array {
  const ok = matchAirports(d, c);
  const { apoff, apidx, apmin } = d.raw;
  const out = new Float32Array(d.count).fill(NaN);
  for (let i = 0; i < d.count; i++)
    for (let k = apoff[i]; k < apoff[i + 1]; k++) if (ok[apidx[k]]) { out[i] = apmin[k]; break; } // sorted by time
  return out;
}

/** Outside the preferred range the match fades to zero over this share of the slider. */
export const FADE = 0.25;

/** 1 inside the preferred range, fading linearly to 0 outside it. Works in slider units. */
export function matchUnit(x: number, lo: number, hi: number): number {
  if (Number.isNaN(x)) return 0;
  const off = x < lo ? lo - x : x > hi ? x - hi : 0;
  return Math.max(0, 1 - off / FADE);
}

/**
 * Weighted average of the layers that are on. Returns -1 where a must-have is missed.
 * Units: one Float32Array of slider positions per criterion.
 */
export function combine(count: number, active: { units: Float32Array; s: Setting }[]): Float32Array {
  const score = new Float32Array(count);
  const total = active.reduce((t, a) => t + a.s.weight, 0);
  if (!total) return score.fill(-1);
  for (const { units, s } of active) {
    const w = s.weight / total;
    for (let i = 0; i < count; i++) {
      if (score[i] < 0) continue;
      const m = matchUnit(units[i], s.lo, s.hi);
      // tolerance: a handle at a rounded value must not exclude that value
      if (s.must && m < 0.995) score[i] = -1;
      else score[i] += m * w;
    }
  }
  return score;
}

const u = (id: string, lo: number | null, hi: number | null, weight: 1 | 2 | 3 = 2, on = true, must = false): [string, Setting] => [
  id, { on, lo: lo === null ? 0 : toUnit(byId[id], lo), hi: hi === null ? 1 : toUnit(byId[id], hi), weight, must }];

const base = (): Settings => Object.fromEntries([
  u('top', 600, 2000, 2, false), u('slope', 5, 15, 2, false), u('relief', 300, 1000, 2, false),
  u('temp', 12, 21, 2, false), u('sun', 7, null, 2, false), u('rain', null, 9, 2, false),
  u('markloops', 15, null, 2, false), u('pathloops', 100, null, 2, false), u('nodeloops', 10, null, 2, false),
  u('popden', 5, 100, 1, false), u('bigtown', 5000, 100000, 1, false), u('villages', 8, null, 1, false),
  u('hotels', 5, null, 2, false), u('food', 17, null, 1, false), u('drive', null, 90, 2, false),
]);
export interface Preset { id: string; label: string; months: number[]; settings: Settings }
const preset = (id: string, label: string, months: number[], ...on: [string, Setting][]): Preset =>
  ({ id, label, months, settings: { ...base(), ...Object.fromEntries(on) } });

export const PRESETS: Preset[] = [
  preset('hills', 'Rolling hills', [4, 5, 8], u('top', 350, 1300), u('slope', 4, 12), u('temp', 12, 20), u('sun', 6, null, 1), u('rain', null, 10, 1), u('markloops', 15, null, 3), u('hotels', 5, null), u('drive', null, 90)),
  preset('alpine', 'High mountains', [6, 7], u('top', 2300, null, 3), u('slope', 17, null), u('rain', null, 13, 1), u('markloops', 8, null, 3), u('hotels', 5, null, 1), u('drive', null, 150)),
  preset('winter', 'Winter sun', [11, 0, 1], u('temp', 11, 22, 3), u('sun', 5, null), u('rain', null, 8), u('top', 300, null, 1), u('markloops', 2, null), u('hotels', 3, null, 1), u('drive', null, 90)),
  preset('flat', 'Flat and easy', [3, 4, 5], u('slope', null, 3.5, 3), u('markloops', 20, null, 3), u('rain', null, 10, 1), u('food', 17, null), u('drive', null, 75, 1)),
  preset('quiet', 'Far from the crowds', [5, 6, 7], u('popden', null, 15, 3), u('bigtown', null, 15000), u('pathloops', 40, null), u('top', 500, null), u('temp', 11, 22, 1)),
];
