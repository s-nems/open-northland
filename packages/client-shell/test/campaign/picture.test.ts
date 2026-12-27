import { expect, it } from 'vitest';
import { routePath, routeTurn } from '../../src/campaign/picture.js';

it('bows a route off the straight line to the side its turn names', () => {
  const from = { x: 0.1, y: 0.5 };
  const to = { x: 0.6, y: 0.5 };
  expect(routePath(from, to, 100, 100, 1)).toBe('M10.0 50.0Q35.0 57.0 60.0 50.0');
  expect(routePath(from, to, 100, 100, -1)).toBe('M10.0 50.0Q35.0 43.0 60.0 50.0');
});

it('alternates the sides of the routes, away from a mission one would lead over', () => {
  const start = { x: 0.8, y: 0.5 };
  const end = { x: 0.2, y: 0.5 };
  const clear = { x: 0.5, y: 0.9 };
  expect([0, 1].map((leg) => routeTurn([start, end, clear], leg, 1))).toEqual([1, -1]);
  // The usual side bows the first route upwards, over the third mission.
  const above = { x: 0.5, y: 0.46 };
  expect(routeTurn([start, end, above], 0, 1)).toBe(-1);
});
