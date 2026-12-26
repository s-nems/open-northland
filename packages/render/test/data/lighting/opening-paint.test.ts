import type { NightOpening } from '@open-northland/data';
import { describe, expect, it } from 'vitest';
import { bodyLights, WALL_REACH } from '../../../src/data/lighting/night-openings.js';
import { paintOpenings } from '../../../src/data/lighting/opening-paint.js';

const RGBA = 4;
const SIDE = 60;
const HOLE = 20;
/** Where the opening stands on the body, its anchor the body's top left. */
const AT = 20;
const BAR = 24;
const CLEAR = 45;

/** A grey body with a dark hole at `AT`, a bright bar across it and one clear column beside it. */
function body() {
  const rgba = new Uint8ClampedArray(SIDE * SIDE * RGBA);
  for (let y = 0; y < SIDE; y++) {
    for (let x = 0; x < SIDE; x++) {
      const hole = x >= AT && x < AT + HOLE && y >= AT && y < AT + HOLE;
      const value = !hole ? 120 : Math.abs(x - BAR) <= 1 ? 250 : 5;
      rgba.set([value, value, value, x === CLEAR ? 0 : 255], (y * SIDE + x) * RGBA);
    }
  }
  return { rgba, width: SIDE, height: SIDE, left: 0, top: 0 };
}

function painted(opening: Partial<NightOpening>) {
  const outline = [AT, AT, AT + HOLE, AT, AT + HOLE, AT + HOLE, AT, AT + HOLE];
  const [group] = bodyLights([{ kind: 'window', panes: 'dark', outline, ...opening }]).groups;
  if (group === undefined) throw new Error('expected one group');
  const picture = paintOpenings(body(), group);
  const at = (x: number, y: number) => {
    const i = ((y - picture.top) * picture.width + (x - picture.left)) * RGBA;
    return [...picture.rgba.slice(i, i + RGBA)] as [number, number, number, number];
  };
  return {
    picture,
    alpha: (x: number, y: number) => at(x, y)[3],
    red: (x: number, y: number) => at(x, y)[0],
  };
}

const MIDDLE = AT + HOLE / 2;

describe('paintOpenings', () => {
  it('lights the glass and leaves the bar across it', () => {
    const { alpha } = painted({});
    expect(alpha(MIDDLE, MIDDLE)).toBeGreaterThan(alpha(BAR, MIDDLE) * 2);
    const inverted = painted({ panes: 'light' });
    expect(inverted.alpha(BAR, MIDDLE)).toBeGreaterThan(inverted.alpha(MIDDLE, MIDDLE) * 2);
  });

  it('lights the wall less the farther it lies, and only where the body is drawn', () => {
    const { picture, alpha } = painted({});
    const edge = AT + HOLE;
    expect(alpha(edge, MIDDLE)).toBeGreaterThan(alpha(edge + 8, MIDDLE));
    expect(alpha(edge + 8, MIDDLE)).toBeGreaterThan(0);
    expect(alpha(CLEAR, MIDDLE)).toBe(0);
    expect([picture.left, picture.top]).toEqual([0, 0]);
    expect(picture.width).toBe(Math.min(SIDE, edge + WALL_REACH));
  });

  it('lights a doorway most at its floor, and a dim opening by its strength', () => {
    const { red } = painted({ kind: 'door', panes: undefined });
    expect(red(MIDDLE, AT + HOLE - 5)).toBeGreaterThan(red(MIDDLE, AT + 4));
    expect(painted({ strength: 0.5 }).alpha(MIDDLE, MIDDLE)).toBeLessThan(
      painted({}).alpha(MIDDLE, MIDDLE) * 0.6,
    );
  });
});
