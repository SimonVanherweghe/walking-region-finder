import { gridDisk } from 'h3-js';
import type { Dataset } from './data';

/** Six neighbours per cell (-1 where there is none). */
export function neighbours(ids: string[]): Int32Array {
  const at = new Map(ids.map((id, i) => [id, i]));
  const out = new Int32Array(ids.length * 6).fill(-1);
  ids.forEach((id, i) => {
    let k = 0;
    for (const n of gridDisk(id, 1)) if (n !== id && k < 6) out[i * 6 + k++] = at.get(n) ?? -1;
  });
  return out;
}

/** Best cells, at least `apartKm` from each other. Good surroundings count for 30%.
 *  `not` leaves out a region and everything as close to it. */
export function topRegions(d: Dataset, score: Float32Array, near: Int32Array, pos: Float32Array, n = 12, apartKm = 60, not = -1): number[] {
  const rank = new Float32Array(score.length);
  const loops = d.raw.markloops;
  const cand: number[] = [];
  for (let i = 0; i < score.length; i++) {
    if (score[i] < 0.5 || (not >= 0 && km(pos, i, not) <= apartKm)) continue;
    let s = 0, c = 0;
    for (let k = i * 6; k < i * 6 + 6; k++) if (near[k] >= 0) { s += Math.max(0, score[near[k]]); c++; }
    // equal scores: the denser marked network goes first
    rank[i] = score[i] * 0.7 + (c ? (s / c) * 0.3 : 0) + Math.log1p(loops[i]) * 0.001;
    cand.push(i);
  }
  cand.sort((a, b) => rank[b] - rank[a]);
  const picked: number[] = [];
  for (const i of cand) {
    if (picked.every((j) => km(pos, i, j) > apartKm)) picked.push(i);
    if (picked.length === n) break;
  }
  const pct = (i: number) => Math.round(score[i] * 100);
  return picked.sort((a, b) => pct(b) - pct(a) || rank[b] - rank[a]);
}
/** pos: lng, lat pairs */
function km(pos: Float32Array, i: number, j: number) {
  const dy = pos[i * 2 + 1] - pos[j * 2 + 1];
  const dx = (pos[i * 2] - pos[j * 2]) * Math.cos((pos[i * 2 + 1] * Math.PI) / 180);
  return Math.hypot(dx, dy) * 111.2;
}
