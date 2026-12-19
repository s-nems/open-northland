import { describe, expect, it } from 'vitest';
import { routeHit } from '../../src/marks/route-hit.js';

const ROUTE = [
  { hx: 2, hy: 2 },
  { hx: 12, hy: 2 },
  { hx: 12, hy: 12 },
];

describe('what of a route lies under a node', () => {
  it('finds a node of the route a hex away, before the legs that meet in it', () => {
    expect(routeHit(ROUTE, { hx: 12, hy: 2 })).toEqual({ kind: 'node', index: 1 });
    expect(routeHit(ROUTE, { hx: 11, hy: 2 })).toEqual({ kind: 'node', index: 1 });
  });

  it('finds the leg a node lies on or beside, and nothing on open ground', () => {
    expect(routeHit(ROUTE, { hx: 7, hy: 2 })).toEqual({ kind: 'leg', after: 0 });
    expect(routeHit(ROUTE, { hx: 7, hy: 3 })).toEqual({ kind: 'leg', after: 0 });
    expect(routeHit(ROUTE, { hx: 12, hy: 7 })).toEqual({ kind: 'leg', after: 1 });
    expect(routeHit(ROUTE, { hx: 6, hy: 9 })).toBeNull();
    // Past a leg's end is off it.
    expect(routeHit(ROUTE, { hx: 16, hy: 2 })).toBeNull();
  });
});
