import { expect, it } from 'vitest';
import { type RouteStop, routeStretches, stretchPlace } from '../../src/campaign/picture.js';

const from = { x: 0.8, y: 0.5 };
const to = { x: 0.2, y: 0.5 };
const middle = (stops: readonly RouteStop[], leg: number, aspect = 1) => {
  const [stretch] = routeStretches(stops, leg, aspect);
  if (stretch === undefined) throw new Error('no route');
  return stretchPlace(stretch, 1 / 2);
};

it('bows a route off the straight line, to the other side at every mission', () => {
  const clear = { x: 0.8, y: 0.9 };
  expect(middle([from, to, clear], 0).x).toBeCloseTo(0.5);
  expect(middle([from, to, clear], 0).y).toBeLessThan(0.5);
  const back = middle([{ x: 0.5, y: 0.9 }, to, from], 1);
  expect(back.y).toBeLessThan(0.5);
  // As far off the line on a wide picture, whose heights are a larger share.
  expect(0.5 - middle([from, to], 0, 2).y).toBeCloseTo((0.5 - middle([from, to], 0).y) * 2);
});

it('bows away from a mission the usual side would lead over', () => {
  expect(middle([from, to, { x: 0.5, y: 0.46 }], 0).y).toBeGreaterThan(0.5);
});

it('leads a route smoothly through the places of its way', () => {
  const way = [
    { x: 0.7, y: 0.2 },
    { x: 0.4, y: 0.1 },
  ];
  const stretches = routeStretches([from, { ...to, way }], 0, 1);
  const ends = stretches.map((stretch) => [stretchPlace(stretch, 0), stretchPlace(stretch, 1)]);
  expect(ends).toEqual([
    [from, way[0]],
    [way[0], way[1]],
    [way[1], to],
  ]);
  for (const [index, [, , home, place]] of stretches.slice(0, -1).entries()) {
    const out = stretches[index + 1]?.[1] ?? place;
    const turn = (out.x - place.x) * (place.y - home.y) - (out.y - place.y) * (place.x - home.x);
    expect(turn).toBeCloseTo(0);
  }
});
