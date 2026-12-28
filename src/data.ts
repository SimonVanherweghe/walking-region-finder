// Loads the prebuilt dataset: one binary file with a typed column per attribute.
export type Column = Uint8Array | Int8Array | Uint16Array | Uint32Array;

interface Meta {
  count: number;
  columns: Record<string, [offset: number, length: number, type: string]>;
  scale: Record<string, number>;
  countries: string[];
  relief: [number, number][];
  /** Columns of the detail files: name, type, scale. */
  fine?: { columns: [string, string, number][] };
  /** Types of hotels and restaurants in the place files: name and group (`stays`: B&Bs, holiday homes and such). */
  places?: { kinds: [string, 'hotels' | 'stays' | 'food'][] };
  released: { overture: string; osm: string };
}

export interface Airports {
  /** The first `covered` airports have drive times; the rest only appear as origins. */
  covered: number;
  iata: string[];
  name: string[];
  city: string[];
  cc: string[];
  x: number[];
  y: number[];
  airlines: string[];
  /** Per covered airport: [other airport, ...airline indexes] */
  routes: number[][][];
}

export interface Towns { n: string[]; c: string; p: number[]; x: number[]; y: number[] }

export interface Dataset {
  meta: Meta;
  count: number;
  ids: string[];
  raw: Record<string, Column>;
  /** Value of a column in real units. */
  get(column: string, cell: number): number;
  airports: Airports;
  towns: Towns;
  geo: GeoJSON.FeatureCollection;
  placeName(cell: number): string;
  country(cell: number): string;
}

const TYPES = { u8: Uint8Array, i8: Int8Array, u16: Uint16Array, u32: Uint32Array } as const;
const url = (f: string) => `${import.meta.env.BASE_URL}data/${f}`;

async function fetchOk(file: string) {
  const r = await fetch(url(file));
  if (!r.ok) throw new Error(`Could not load ${file} (${r.status})`);
  return r;
}

export async function loadData(onProgress: (share: number) => void): Promise<Dataset> {
  const json = async <T>(f: string) => (await fetchOk(f)).json() as Promise<T>;
  const small = Promise.all([
    json<Meta>('meta.json'), json<Airports>('airports.json'), json<Towns>('towns.json'), json<GeoJSON.FeatureCollection>('geo.json'),
  ]);
  small.catch(() => {}); // reported by the await below; without this a fast failure also counts as unhandled
  const res = await fetchOk('cells.bin');
  const meta0 = await json<Meta>('meta.json');
  const total = Math.max(...Object.values(meta0.columns).map(([o, n, t]) => o + n * (t === 'u64' ? 8 : TYPES[t as keyof typeof TYPES].BYTES_PER_ELEMENT)));
  const bytes = new Uint8Array(total);
  const reader = res.body!.getReader();
  let at = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    bytes.set(value, at);
    at += value.length;
    onProgress(at / total);
  }
  if (at !== total) throw new Error('The region data arrived incomplete. Reload to try again.');
  const [meta, airports, towns, geo] = await small;
  return makeDataset(bytes.buffer, meta, airports, towns, geo);
}

export function makeDataset(buffer: ArrayBuffer, meta: Meta, airports: Airports, towns: Towns, geo: GeoJSON.FeatureCollection): Dataset {
  const raw: Record<string, Column> = {};
  let ids: string[] = [];
  for (const [name, [offset, length, type]] of Object.entries(meta.columns)) {
    if (type === 'u64') ids = Array.from(new BigUint64Array(buffer, offset, length), (v) => v.toString(16));
    else raw[name] = new TYPES[type as keyof typeof TYPES](buffer, offset, length);
  }
  return {
    meta, count: meta.count, ids, raw, airports, towns, geo,
    get: (c, i) => raw[c][i] * (meta.scale[c] ?? 1),
    placeName: (i) => towns.n[raw.name[i]],
    country: (i) => meta.countries[raw.country[i]],
  };
}
