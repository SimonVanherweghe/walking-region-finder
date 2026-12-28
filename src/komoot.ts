/** Beyond this distance from the centre, hikes "in view" means nothing useful. */
const FAR = 100_000;

/** Hikes on Komoot around a point, at most `metres` away. Empty when the view is too wide. */
export function komootUrl(lat: number, lng: number, metres: number): string {
  if (!(metres <= FAR)) return '';
  const q = new URLSearchParams({ sport: 'hike', map: 'true', max_distance: String(Math.max(1000, Math.round(metres))), pageNumber: '1' });
  return `https://www.komoot.com/discover/Location/@${lat.toFixed(6)},${lng.toFixed(6)}/tours?${q}`;
}
