import { expect, it } from 'vitest';
import { komootUrl } from './komoot';

it('links to hikes around a point', () => {
  expect(komootUrl(36.8509382, -4.8181182, 4820.4)).toBe('https://www.komoot.com/discover/Location/@36.850938,-4.818118/tours?sport=hike&map=true&max_distance=4820&pageNumber=1');
});
it('never searches closer than 1 km, and not at all when zoomed far out', () => {
  expect(komootUrl(1, 2, 80)).toContain('max_distance=1000&');
  expect(komootUrl(1, 2, 100_001)).toBe('');
});
