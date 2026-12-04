import { describe, expect, it } from 'vitest';
import { doorBobsByBody, lookDoors } from '../../../src/content/building-gfx/doors.js';
import type { LookSource } from '../../../src/content/building-gfx/look-art.js';
import type { BuildingBobRow, ContentIr } from '../../../src/content/ir/rows.js';

const VIKING = 1;
const FRANK = 2;
const DEFAULT_BMD = 'data/x/ls_houses_viking.bmd';
const VIKING2_BMD = 'data/x/ls_houses_viking2.bmd';
const FRANK_BMD = 'data/x/ls_houses_frank.bmd';

function row(typeId: number, bobId: number, over: Partial<BuildingBobRow> = {}): BuildingBobRow {
  return { tribeId: VIKING, typeId, level: 0, bmd: DEFAULT_BMD, paletteName: 'house01', bobId, ...over };
}

describe('doorBobsByBody', () => {
  it("keys each door by the body its own record draws at that level, in the body's page", () => {
    const bodies = [
      row(6, 41),
      row(7, 44, { level: 1 }),
      row(20, 9, { bmd: VIKING2_BMD }),
      row(22, 47, { level: 2 }),
      row(23, 45, { level: 3 }),
      row(24, 45, { level: 3 }),
    ];
    const doors = [
      row(6, 56),
      row(7, 57, { level: 1 }),
      row(20, 90, { bmd: VIKING2_BMD }),
      row(8, 58), // no body at this type and level
      row(22, 41, { level: 2 }), // names another house's body, a placeholder row
      row(23, 60, { level: 3 }),
      row(24, 61, { level: 3 }), // a second record claims body 45 with another door
    ];
    expect(doorBobsByBody(bodies, doors)).toEqual({
      '41:': 56,
      '44:': 57,
      '9:ls_houses_viking2.house01': 90,
    });
  });
});

describe('lookDoors', () => {
  it("takes the door rows of each pair's default look only, which a variant sharing its body opens", () => {
    const HOME = 2;
    const PATRICIAN = 3;
    const frank = { bmd: FRANK_BMD, tribeId: FRANK };
    const ir: ContentIr = {
      buildingBobs: [
        row(HOME, 28, { ...frank, editName: 'frank home' }),
        row(PATRICIAN, 28, { ...frank, editName: 'frank patricianhouse' }),
      ],
      buildingDoors: [
        row(HOME, 70, { ...frank, editName: 'frank home' }),
        row(PATRICIAN, 66, { ...frank, editName: 'frank patricianhouse' }),
      ],
    };
    const looks = [
      { set: 'frank', typeId: HOME, record: { tribeId: FRANK, editName: 'frank home' } },
      {
        set: 'frank',
        typeId: PATRICIAN,
        record: { tribeId: FRANK, editName: 'frank patricianhouse' },
        mapOnly: true,
      },
    ];
    const source = (look: (typeof looks)[number]): LookSource => ({
      typeId: look.typeId,
      record: look.record,
      stageLevels: [0],
      level: 0,
    });
    const sources = looks.map(source);
    const content = { buildingLooks: looks } as unknown as Parameters<typeof lookDoors>[0];
    // The patrician record is a map-only variant whose door row names the timber home's body too: taken,
    // it would contest that body and leave the home's own door shut.
    expect(lookDoors(content, sources, ir)).toEqual({ '28:ls_houses_frank.house01': 70 });
  });
});
