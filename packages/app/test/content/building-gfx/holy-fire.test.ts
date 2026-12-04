import { describe, expect, it } from 'vitest';
import { holyFireLookup } from '../../../src/content/building-gfx/holy-fire.js';
import type { LookSource } from '../../../src/content/building-gfx/look-art.js';
import { HOLY_FIRE_EFFECT_NAME } from '../../../src/content/ir/joins.js';
import type { ContentIr } from '../../../src/content/ir/rows.js';

const VIKING = 1;
const HOME = 4;
const HQ = 1;
const TEMPLE = 37;
/** The rung of the home's type in its upgrade chain: its look's first stage stands at this level. */
const HOME_RUNG = 2;

const ir: ContentIr = {
  buildingHolyFirePoints: [
    { tribeId: VIKING, typeId: HOME, level: 2, editName: 'viking home', x: -80, y: 24 },
    { tribeId: VIKING, typeId: HQ, level: 0, editName: 'viking headquarters', x: 17, y: 38 },
    { tribeId: VIKING, typeId: HQ, level: 0, editName: 'viking headquarters', x: -63, y: 16 },
    { tribeId: VIKING, typeId: HQ, level: 0, editName: 'viking headquarters house', x: 19, y: 66 },
    { tribeId: VIKING, typeId: TEMPLE, level: 0, editName: 'viking temple', x: 5, y: 20 },
  ],
  buildings: [
    { typeId: HOME, id: 'home_level_02', kind: 'home' },
    { typeId: HQ, id: 'headquarters', kind: 'storage', prayerSite: 'headquarters' },
    { typeId: TEMPLE, id: 'work_temple', kind: 'workplace', prayerSite: 'temple' },
  ],
};

const source = (typeId: number, editName: string, stageLevels: number[], level = 0): LookSource => ({
  typeId,
  record: { tribeId: VIKING, editName },
  stageLevels,
  level,
});

describe('holyFireLookup', () => {
  const [HOME_LOOK, HQ_LOOK, HALL_LOOK, TEMPLE_LOOK] = [0, 1, 2, 3];
  const lookup = holyFireLookup(ir, [
    source(HOME, 'viking home', [2], HOME_RUNG),
    source(HQ, 'viking headquarters', [0]),
    source(HQ, 'viking headquarters house', [0]),
    source(TEMPLE, 'viking temple', [0]),
  ]);

  it("burns at its look's own record's points, at the stage's record level", () => {
    expect(lookup(HOME_LOOK, HOME_RUNG)).toEqual({
      name: HOLY_FIRE_EFFECT_NAME,
      points: [{ x: -80, y: 24 }],
      perpetual: false,
    });
    expect(lookup(HQ_LOOK, 0)?.points).toEqual([
      { x: 17, y: 38 },
      { x: -63, y: 16 },
    ]);
    expect(lookup(HALL_LOOK, 0)?.points).toEqual([{ x: 19, y: 66 }]);
    expect(lookup(HOME_LOOK, HOME_RUNG + 1)).toBeUndefined();
  });

  it('keeps the fire of a prayer site burning without oil, and only there', () => {
    expect(lookup(TEMPLE_LOOK, 0)?.perpetual).toBe(true);
    expect(lookup(HQ_LOOK, 0)?.perpetual).toBe(true);
    expect(lookup(HOME_LOOK, HOME_RUNG)?.perpetual).toBe(false);
  });
});
