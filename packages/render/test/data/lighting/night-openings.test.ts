import type { NightOpening } from '@open-northland/data';
import { describe, expect, it } from 'vitest';
import { bodyLights, paintOpening } from '../../../src/data/lighting/night-openings.js';

const RGBA = 4;
const square = (x: number, y: number, side: number, kind: NightOpening['kind'] = 'window'): NightOpening => ({
  kind,
  ...(kind === 'window' ? { panes: 'dark' as const } : {}),
  outline: [x, y, x + side, y, x + side, y + side, x, y + side],
});

describe('bodyLights', () => {
  it('lights neighbouring windows by one halo and a far one by its own', () => {
    const { halos } = bodyLights([square(0, 0, 10), square(100, 0, 10), square(20, 0, 10)]);
    expect(halos).toEqual([
      { kind: 'window', x: 105, y: 5, spread: 5 },
      { kind: 'window', x: 15, y: 5, spread: 15 },
    ]);
  });

  it('joins two groups that a window between them brings together', () => {
    expect(bodyLights([square(0, 0, 10), square(30, 0, 10), square(15, 0, 10)]).halos).toHaveLength(1);
  });

  it('keeps a fire a light of its own beside a door', () => {
    const { halos } = bodyLights([square(0, 0, 10, 'door'), square(12, 0, 10, 'fire')]);
    expect(halos.map(({ kind }) => kind)).toEqual(['window', 'flame']);
  });
});

describe('paintOpening', () => {
  const SIDE = 4;
  /** A 4 px body whose anchor is its bottom left, black with one white column and one clear px. */
  const body = () => {
    const rgba = new Uint8ClampedArray(SIDE * SIDE * RGBA);
    for (let i = 0; i < SIDE * SIDE; i++) {
      rgba.fill(i % SIDE === 1 ? 255 : 0, i * RGBA, i * RGBA + 3);
      rgba[i * RGBA + 3] = i === SIDE * SIDE - 1 ? 0 : 255;
    }
    return { rgba, width: SIDE, height: SIDE, left: 0, top: -SIDE };
  };
  const paint = (opening: NightOpening, pad = 0) => {
    const [bounded] = bodyLights([opening]).openings;
    if (bounded === undefined) throw new Error('no opening');
    return paintOpening(body(), bounded, pad);
  };
  const alphaAt = (out: Uint8ClampedArray, width: number, x: number, y: number) =>
    out[(y * width + x) * RGBA + 3] ?? 0;

  it('lights the dark glass fully and leaves the bar over it mostly as drawn', () => {
    const out = paint(square(0, -SIDE, SIDE));
    expect(alphaAt(out, SIDE, 0, 0)).toBe(255);
    expect(alphaAt(out, SIDE, 1, 0)).toBeLessThan(128);
    expect(alphaAt(out, SIDE, 3, 3)).toBe(0); // the body draws nothing there
  });

  it('takes the light part for the glass where the panes are the light ones', () => {
    const out = paint({ ...square(0, -SIDE, SIDE), panes: 'light' });
    expect(alphaAt(out, SIDE, 1, 0)).toBe(255);
    expect(alphaAt(out, SIDE, 0, 0)).toBeLessThan(128);
  });

  it('pads the picture with clear px, and paints nothing past the outline', () => {
    const pad = 1;
    const width = 2 + pad * 2;
    const out = paint(square(2, -SIDE, 2), pad);
    expect(out).toHaveLength(width * width * RGBA);
    expect(alphaAt(out, width, 0, 1)).toBe(0);
    expect(alphaAt(out, width, 1, 1)).toBeGreaterThan(0);
  });
});
