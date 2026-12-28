// The hotels and restaurants themselves, loaded when a region or small hexagon is opened.
// One file per H3 resolution 4 cell, written by pipeline/stays.py.
import { cellToChildren, cellToLatLng, cellToParent, greatCircleDistance, gridDisk, latLngToCell } from 'h3-js';
import type { Dataset } from './data';
import { unzip } from './fine';

/** Around a small hexagon we count within this distance: a circle about as large as a region. */
export const NEAR_KM = 9;
export type PlaceGroup = 'hotels' | 'stays' | 'food';
export interface Place { name: string; kind: string; group: PlaceGroup; lat: number; lng: number; km: number; here: boolean }
/** Columns; x and y in 1/10,000 degree, k points to meta.places.kinds. */
export interface PlaceFile { n: string[]; k: number[]; x: number[]; y: number[] }

const files = new Map<string, Promise<PlaceFile>>();
function load(id: string): Promise<PlaceFile> {
  let f = files.get(id);
  if (!f) {
    f = (async () => {
      const r = await fetch(`${import.meta.env.BASE_URL}data/places/${id}.bin`);
      if (!r.ok) throw new Error(`Could not load places (${r.status})`);
      return JSON.parse(new TextDecoder().decode(await unzip(r))) as PlaceFile;
    })();
    f.catch(() => files.delete(id));
    files.set(id, f);
  }
  return f;
}

const known = new WeakMap<Dataset, Set<string>>();
/** Files that can hold places for a region (resolution 5) or small hexagon (7). */
export function filesFor(d: Dataset, cell: string, small: boolean): string[] {
  let all = known.get(d);
  if (!all) known.set(d, (all = new Set(d.ids.map((c) => cellToParent(c, 4)))));
  const cells = small ? gridDisk(cell, 5) : cellToChildren(cell, 7).flatMap((c) => gridDisk(c, 1));
  return [...new Set(cells.map((c) => cellToParent(c, 4)))].filter((c) => all.has(c));
}

/** The places that make up the counts, nearest to the middle first. */
export function pick(parts: PlaceFile[], kinds: [string, PlaceGroup][], cell: string, small: boolean): Place[] {
  const middle = cellToLatLng(cell), out: Place[] = [];
  for (const p of parts) p.n.forEach((name, i) => {
    const lat = p.y[i] / 1e4, lng = p.x[i] / 1e4;
    if (small ? Math.abs(lat - middle[0]) > 0.09 : latLngToCell(lat, lng, 5) !== cell) return;
    const km = greatCircleDistance(middle, [lat, lng], 'km');
    if (small && km > NEAR_KM) return;
    out.push({ name, kind: kinds[p.k[i]][0], group: kinds[p.k[i]][1], lat, lng, km, here: small && latLngToCell(lat, lng, 7) === cell });
  });
  return out.sort((a, b) => a.km - b.km);
}

export async function placesAt(d: Dataset, cell: string, small: boolean): Promise<Place[]> {
  return pick(await Promise.all(filesFor(d, cell, small).map(load)), d.meta.places!.kinds, cell, small);
}
