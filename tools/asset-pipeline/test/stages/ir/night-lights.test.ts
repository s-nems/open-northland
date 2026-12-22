import { describe, expect, it } from 'vitest';
import { parseNightLights } from '../../../src/stages/ir/night-lights.js';

const BODY = { bmd: 'data/engine2d/bin/bobs/ls_houses_viking.bmd', bob: 41 };
const WINDOW = { kind: 'window', panes: 'dark', outline: [-20, -90, -10, -90, -10, -70, -20, -70] };
const file = (bodies: unknown[], version = 1) => ({ version, bodies });

describe('parseNightLights', () => {
  it('reads a body with its openings, and one nothing shines on', () => {
    expect(
      parseNightLights(
        file([
          { ...BODY, openings: [WINDOW] },
          { ...BODY, bob: 53, openings: [] },
        ]),
      ),
    ).toEqual([
      { bmd: BODY.bmd, bobId: 41, openings: [WINDOW] },
      { bmd: BODY.bmd, bobId: 53, openings: [] },
    ]);
  });

  it.each([
    ['another version', file([], 2)],
    [
      'a body given twice',
      file([
        { ...BODY, openings: [] },
        { ...BODY, openings: [] },
      ]),
    ],
    [
      'a window without its panes',
      file([{ ...BODY, openings: [{ kind: 'window', outline: WINDOW.outline }] }]),
    ],
    ['panes on a door', file([{ ...BODY, openings: [{ ...WINDOW, kind: 'door' }] }])],
    ['half a corner', file([{ ...BODY, openings: [{ ...WINDOW, outline: [0, 0, 4, 0, 4, 4, 0] }] }])],
    ['two corners', file([{ ...BODY, openings: [{ ...WINDOW, outline: [0, 0, 4, 4] }] }])],
  ])('refuses %s', (_, document) => {
    expect(() => parseNightLights(document)).toThrow();
  });
});
