import type { VehicleGraphics } from '@open-northland/data';
import { describe, expect, it } from 'vitest';
import type { ContentIr } from '../src/ir/rows.js';
import { nightLightLookup, vehicleLanternLookup } from '../src/night-lights.js';
import { FACING } from '../src/settler-gfx/seq-anim.js';

const HOME_BOB = 41;
const STOCK_BOB = 53;
const IR: ContentIr = {
  nightLights: [
    {
      bmd: 'data/engine2d/bin/bobs/ls_houses_viking.bmd',
      bobId: HOME_BOB,
      openings: [{ kind: 'door', outline: [0, 0, 8, 0, 8, 12, 0, 12] }],
    },
    { bmd: 'data/engine2d/bin/bobs/ls_houses_viking.bmd', bobId: STOCK_BOB, openings: [] },
  ],
};

describe('nightLightLookup', () => {
  const lookup = nightLightLookup(IR, 'ls_houses_viking.house01');

  it('gives a body its lights under any palette, and the default atlas for an absent layer', () => {
    const lights = lookup('ls_houses_viking.player_03', HOME_BOB);
    expect(lights?.openings).toHaveLength(1);
    expect(lookup(undefined, HOME_BOB)).toBe(lights);
  });

  it('leaves a body nothing shines on, and one of another bob set, dark', () => {
    expect(lookup(undefined, STOCK_BOB)).toBeUndefined();
    expect(lookup('ls_houses_frank.house01', HOME_BOB)).toBeUndefined();
  });
});

describe('vehicleLanternLookup', () => {
  const SHIP = 3;
  const [VIKING, FRANK, EGYPT] = [1, 2, 5] as const;

  it('turns the places of the movement directions into the facings a vehicle draws in', () => {
    const EAST_FIRST: [number, number][] = [10, 11, 12, 13, 14, 15, 16, 17].map((x) => [x, -150]);
    const lookup = vehicleLanternLookup(
      { vehicleLanterns: [{ vehicleType: SHIP, places: EAST_FIRST }] },
      VIKING,
    );
    expect(lookup(SHIP, VIKING, FACING.E)).toEqual([10, -150]);
    expect(lookup(SHIP, VIKING, FACING.W)).toEqual([13, -150]);
    expect(lookup(SHIP + 1, VIKING, FACING.E)).toBeUndefined();
  });

  it("hangs it on a tribe's own ship, and on the base tribe's for a tribe that draws none", () => {
    const row = (tribe: number) => ({ tribe, vehicleType: SHIP }) as VehicleGraphics;
    const at = (x: number) => new Array<[number, number]>(8).fill([x, -150]);
    const ir: ContentIr = {
      vehicleGraphics: [row(VIKING), row(FRANK)],
      vehicleLanterns: [
        { vehicleType: SHIP, places: at(1) },
        { vehicleType: SHIP, tribes: [FRANK], places: at(2) },
      ],
    };
    const x = (tribe: number, baseTribe: number) =>
      vehicleLanternLookup(ir, baseTribe)(SHIP, tribe, FACING.E)?.[0];
    expect([x(VIKING, VIKING), x(FRANK, VIKING), x(EGYPT, VIKING), x(EGYPT, FRANK)]).toEqual([1, 2, 1, 2]);
  });
});
