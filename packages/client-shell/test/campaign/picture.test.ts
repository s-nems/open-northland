import { expect, it } from 'vitest';
import { routePath } from '../../src/campaign/picture.js';

it('bows a route off the straight line to the side its turn names', () => {
  const from = { x: 0.1, y: 0.5 };
  const to = { x: 0.6, y: 0.5 };
  expect(routePath(from, to, 100, 100, 1)).toBe('M10.0 50.0Q35.0 57.0 60.0 50.0');
  expect(routePath(from, to, 100, 100, -1)).toBe('M10.0 50.0Q35.0 43.0 60.0 50.0');
});
