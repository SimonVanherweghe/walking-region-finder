/** Match 0..1 to colour. Diverging: red (does not suit) - neutral - teal (suits). */
export const RAMP: [number, string][] = [
  [0, '#a3162b'], [0.3, '#d9573f'], [0.52, '#eeb294'], [0.66, '#ece8dc'], [0.8, '#8fc7bb'], [0.91, '#2f9489'], [1, '#045a57'],
];
export const rampCss = `linear-gradient(90deg, ${RAMP.map(([p, c]) => `${c} ${p * 100}%`).join(', ')})`;
const rgb = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
export function rampColor(v: number): string {
  let i = 1;
  while (i < RAMP.length - 1 && RAMP[i][0] < v) i++;
  const [a, ca] = RAMP[i - 1], [b, cb] = RAMP[i];
  const t = Math.min(1, Math.max(0, (v - a) / (b - a)));
  const p = rgb(ca), q = rgb(cb);
  return `rgb(${p.map((x, k) => Math.round(x + (q[k] - x) * t)).join(' ')})`;
}
/** Dark text on the pale middle, white on the ends. */
export const rampInk = (v: number) => (v < 0.4 || v > 0.87 ? '#fff' : '#17190f');
/** 256 x 1 RGBA lookup texture. */
export function rampTexture(): Uint8Array {
  const out = new Uint8Array(1024);
  for (let i = 0; i < 256; i++) out.set([...rampColor(i / 255).match(/\d+/g)!.map(Number), 255], i * 4);
  return out;
}
