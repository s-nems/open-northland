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
    ).toEqual({
      nightLights: [
        { bmd: BODY.bmd, bobId: 41, openings: [WINDOW] },
        { bmd: BODY.bmd, bobId: 53, openings: [] },
      ],
      vehicleLanterns: [],
    });
  });

  it('refuses a vehicle without a place for its lantern in every direction', () => {
    const vehicle = (places: number) => ({
      ...file([]),
      vehicles: [{ vehicleType: 3, places: new Array(places).fill([0, -150]) }],
    });
    expect(parseNightLights(vehicle(8)).vehicleLanterns).toHaveLength(1);
    expect(() => parseNightLights(vehicle(7))).toThrow();
  });

  it('takes a vehicle type once for each tribe with a body of its own, and once for the rest', () => {
    const places = new Array(8).fill([0, -150]);
    const vehicles = (...tribes: (number[] | undefined)[]) =>
      parseNightLights({ ...file([]), vehicles: tribes.map((t) => ({ vehicleType: 3, tribes: t, places })) });
    expect(vehicles(undefined, [2, 3], [4]).vehicleLanterns).toHaveLength(3);
    expect(() => vehicles(undefined, undefined)).toThrow(/vehicle type 3 is listed twice/);
    expect(() => vehicles([2, 3], [3])).toThrow(/of tribe 3 is listed twice/);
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
