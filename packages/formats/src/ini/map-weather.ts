/**
 * `[misc_weather]` reducer: a `set<kind>rectangle <x1> <y1> <x2> <y2> <density>` row a map lays down
 * at load, coordinates in half-cell nodes and density on the original's `0..10000` scale.
 */
import type { MapWeatherRectangle } from '@open-northland/data';
import type { RuleProp } from './grammar.js';
import { ownEntry } from './props.js';

const RECTANGLE_KINDS: Readonly<Record<string, MapWeatherRectangle['weather']>> = {
  setrainrectangle: 'rain',
  setsnowrectangle: 'snow',
  setsandrectangle: 'sand',
};

function int(token: string | undefined): number | undefined {
  if (token === undefined) return undefined;
  const n = Number.parseInt(token, 10);
  return Number.isNaN(n) ? undefined : n;
}

/**
 * One row's rectangle, or undefined for an unknown key or a row short of five numbers, which the
 * original skips. Corners are ordered per axis as the original swaps them (the corpus authors some
 * right-to-left or bottom-to-top).
 */
export function weatherRectangle(p: RuleProp): MapWeatherRectangle | undefined {
  const weather = ownEntry(RECTANGLE_KINDS, p.key);
  if (weather === undefined) return undefined;
  const [x1, y1, x2, y2, density] = p.values.map(int);
  if (x1 === undefined || y1 === undefined || x2 === undefined || y2 === undefined || density === undefined)
    return undefined;
  return {
    weather,
    min: { hx: Math.min(x1, x2), hy: Math.min(y1, y2) },
    max: { hx: Math.max(x1, x2), hy: Math.max(y1, y2) },
    density,
  };
}
