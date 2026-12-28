// Detail for zooming in: every region (about 250 km²) split in 49 hexagons of about 5 km².
// Loaded per tile, an H3 resolution 3 cell; pipeline/fine.py describes the file layout.
import { cellToChildren, cellToParent, latLngToCell } from 'h3-js';
import type { Column, Dataset } from './data';

export const FINE_ZOOM = 7;
export const PER_REGION = 49;
const LAPSE = 0.006; // °C per metre, as in the pipeline
const TYPES = { u8: Uint8Array, u16: Uint16Array, u32: Uint32Array } as const;

export interface Tile {
  id: string;
  /** Region index of each block of 49 cells. */
  regions: number[];
  cells: string[];
  row: Map<string, number>;
  raw: Record<string, Column>;
  /** Per region: 49 drive times for each airport in that region's list. 255 = over 4 hours. */
  minutes: Uint8Array[];
}
/** One fine cell. */
export interface Spot { tile: Tile; row: number }
export const regionOf = (s: Spot) => s.tile.regions[Math.floor(s.row / PER_REGION)];

export async function unzip(r: Response): Promise<ArrayBuffer> {
  const b = await r.arrayBuffer(), head = new Uint8Array(b, 0, 2);
  // some servers unpack it on the way
  if (head[0] !== 0x1f || head[1] !== 0x8b) return b;
  return new Response(new Blob([b]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
}

export function readTile(d: Dataset, id: string, regions: number[], b: ArrayBuffer): Tile {
  const n = regions.length * PER_REGION, raw: Tile['raw'] = {}, minutes: Uint8Array[] = [];
  const size = d.meta.fine!.columns.reduce((t, [, type]) => t + n * TYPES[type as keyof typeof TYPES].BYTES_PER_ELEMENT, 0)
    + regions.reduce((t, i) => t + (d.raw.apoff[i + 1] - d.raw.apoff[i]) * PER_REGION, 0);
  if (size !== b.byteLength) throw new Error(`Detail file ${id} does not fit the region data`);
  let at = 0;
  for (const [name, type] of d.meta.fine!.columns) {
    const T = TYPES[type as keyof typeof TYPES];
    raw[name] = new T(b, at, n);
    at += n * T.BYTES_PER_ELEMENT;
  }
  for (const i of regions) {
    const size = (d.raw.apoff[i + 1] - d.raw.apoff[i]) * PER_REGION;
    minutes.push(new Uint8Array(b, at, size));
    at += size;
  }
  // all children of a region have the same length, so text order is the numeric order of the pipeline
  const cells = regions.flatMap((i) => cellToChildren(d.ids[i], 7).sort());
  return { id, regions, cells, row: new Map(cells.map((c, k) => [c, k])), raw, minutes };
}

export class FineStore {
  private tiles = new Map<string, { regions: number[]; box: [number, number, number, number]; data?: Promise<Tile> }>();
  constructor(private d: Dataset, pos: Float32Array) {
    if (!d.meta.fine) return;
    d.ids.forEach((c, i) => {
      const id = cellToParent(c, 3), x = pos[i * 2], y = pos[i * 2 + 1];
      const t = this.tiles.get(id);
      if (!t) return void this.tiles.set(id, { regions: [i], box: [x, y, x, y] });
      t.regions.push(i);
      t.box = [Math.min(t.box[0], x), Math.min(t.box[1], y), Math.max(t.box[2], x), Math.max(t.box[3], y)];
    });
  }
  /** Tiles in view, with a margin so that small moves need no loading. */
  within(w: number, s: number, e: number, n: number): string[] {
    const mx = 0.3 + (e - w) * 0.1, my = 0.2 + (n - s) * 0.1;
    return [...this.tiles].filter(([, { box: b }]) => b[0] < e + mx && b[2] > w - mx && b[1] < n + my && b[3] > s - my).map(([id]) => id);
  }
  load(id: string): Promise<Tile> {
    const t = this.tiles.get(id)!;
    return (t.data ??= (async () => {
      const r = await fetch(`${import.meta.env.BASE_URL}data/fine/${id}.bin`);
      if (!r.ok) throw new Error(`Could not load detail (${r.status})`);
      return readTile(this.d, id, t.regions, await unzip(r));
    })().catch((e) => { t.data = undefined; throw e; })); // try again on the next move
  }
}

export function spotAt(tiles: Tile[], lat: number, lng: number): Spot | null {
  const c = latLngToCell(lat, lng, 7);
  for (const tile of tiles) { const row = tile.row.get(c); if (row !== undefined) return tile.raw.land[row] ? { tile, row } : null; }
  return null;
}

/** Temperature difference between a fine cell and the average of its region. */
export const cooler = (d: Dataset, s: Spot) => LAPSE * (s.tile.raw.mean[s.row] - d.get('mean', regionOf(s)));

/** Drive minutes to the k-th airport in the list of the spot's region, or NaN. */
export function minutesTo(s: Spot, k: number): number {
  const m = s.tile.minutes[Math.floor(s.row / PER_REGION)][k * PER_REGION + (s.row % PER_REGION)];
  return m === 255 ? NaN : m;
}

/** Real value of one layer for every cell of the tiles. `region` holds the values per region, `airports` the matching ones. */
export function fineValues(d: Dataset, tiles: Tile[], id: string, region: Float32Array, airports: Uint8Array, column = id): Float32Array {
  const out = new Float32Array(tiles.reduce((n, t) => n + t.cells.length, 0));
  let at = 0;
  for (const tile of tiles) {
    const a = tile.raw[column], scale = d.meta.fine!.columns.find((c) => c[0] === column)?.[2] ?? 1;
    for (let row = 0; row < tile.cells.length; row++, at++) {
      if (a) { out[at] = a[row] * scale; continue; }
      const i = tile.regions[Math.floor(row / PER_REGION)];
      if (id === 'temp') out[at] = region[i] - cooler(d, { tile, row });
      else if (id === 'drive') {
        let best = NaN;
        const from = d.raw.apoff[i], n = d.raw.apoff[i + 1] - from;
        for (let k = 0; k < n; k++) if (airports[d.raw.apidx[from + k]]) { const m = minutesTo({ tile, row }, k); if (!(m >= best)) best = Number.isNaN(m) ? best : m; }
        out[at] = best;
      } else out[at] = region[i]; // sun and rain come from a 28 km grid: no finer detail exists
    }
  }
  return out;
}
