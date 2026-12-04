import type { Simulation } from '@open-northland/sim';
import { describe, expect, it } from 'vitest';
import { GARRISON_FINIALS, PLACED_GARRISON_MASTS } from '../../../src/catalog/building-tweaks.js';
import type { ContentIr } from '../../../src/content/ir/rows.js';
import type { HouseLooks } from '../../../src/game/snapshot/house.js';
import { buildingModels } from '../../../src/view/runtime/read-models.js';

type ContentBuilding = Simulation['content']['buildings'][number];

const FOOTPRINT = { blocked: [], familyBody: [], reserved: [], workArea: [] };

/** A content building with only the fields the index reads set; the rest are the empty defaults a
 *  building with no crew, stock, recipes or construction stage carries. */
const building = (typeId: number, id: string): ContentBuilding => ({
  typeId,
  id,
  kind: 'workplace',
  homeSize: 0,
  furnishedFamilies: 0,
  workers: [],
  stock: [],
  produces: [],
  recipes: [],
  construction: [],
  buildOnBioPattern: false,
  refillsOwnStock: false,
  canEnableDefenceMode: false,
  ignoreContinents: false,
  shelterCapacity: 0,
  footprint: FOOTPRINT,
  tribeVariants: [],
  recordFootprints: [],
});

/** An IR carrying just the flag-point lanes the index reads. */
function ir(
  flag: readonly { tribeId: number; typeId: number; x: number; y: number }[],
  mast: readonly { tribeId: number; typeId: number; x: number; y: number }[] = [],
): ContentIr {
  const row = (r: { tribeId: number; typeId: number; x: number; y: number }) => ({ ...r, level: 0 });
  return { buildingFlagPoints: flag.map(row), buildingSoldierFlagPoints: mast.map(row) };
}

const VIKING = 1;
const FRANK = 2;
const SARACEN = 4;
/** A tribe whose art no world here loads. */
const UNLOADED = 7;
const PALACE = 20;
const TOWER = 40;
const SARACEN_BODY = {
  blocked: [{ dx: 0, dy: 0 }],
  familyBody: [{ dx: 0, dy: 0 }],
  reserved: [],
  workArea: [],
};

/** One look per type and tribe the tests ask for, each its pair's only one, so it draws by its record
 *  tribe and no record of its own. */
const LOOKS: HouseLooks = [
  ...[1, 2, 7, 23, 31, PALACE, TOWER].map((typeId) => [typeId, VIKING] as const),
  [1, FRANK],
  [PALACE, FRANK],
  [TOWER, FRANK],
  [PALACE, SARACEN],
  [TOWER, SARACEN],
  [TOWER, UNLOADED],
].map(([typeId, tribe]) => ({
  set: `set ${tribe}`,
  typeId,
  record: { tribeId: tribe, editName: `house ${typeId}` },
  footprint: typeId === PALACE && tribe === SARACEN ? SARACEN_BODY : FOOTPRINT,
}));
/** The house `tribe` stands as `typeId`. */
const house = (typeId: number, tribe: number) => ({
  look: LOOKS.findIndex((look) => look.typeId === typeId && look.record.tribeId === tribe),
});

describe('view building models', () => {
  it('keeps an authored body’s sign anchor with its entity and retires it on a type or tribe change', () => {
    const { infoOf } = buildingModels(
      [building(1, 'base'), building(2, 'upgraded')],
      LOOKS,
      ir([{ tribeId: VIKING, typeId: 1, x: 10, y: 11 }]),
      [VIKING],
      new Map([
        [4, { typeId: 1, tribe: VIKING, level: 0, body: 20, flagPoint: { x: 20, y: 21 } }],
        [5, { typeId: 1, tribe: VIKING, level: 0, body: 30 }],
      ]),
    );
    expect(infoOf(1, house(1, VIKING), 4)?.flagPoint).toEqual({ x: 20, y: 21 });
    expect(infoOf(1, house(1, VIKING), 5)?.flagPoint).toBeUndefined();
    expect(infoOf(1, house(1, VIKING), 6)?.flagPoint).toEqual({ x: 10, y: 11 });
    expect(infoOf(1, house(1, FRANK), 4)?.flagPoint).toEqual({ x: 10, y: 11 });
    expect(infoOf(2, house(2, VIKING), 4)?.flagPoint).toBeUndefined();
    expect(infoOf(1, house(1, VIKING), 4)).toBe(infoOf(1, house(1, VIKING), 4));
  });

  it('carries the extracted sign-post anchor of the drawing tribe', () => {
    const SMITHY = 23;
    const FARM = 31;
    const crewed = { ...building(FARM, 'farm'), workers: [{ jobType: 1, count: 4 }] };
    const { infoOf } = buildingModels(
      [building(SMITHY, 'smithy'), crewed],
      LOOKS,
      ir([{ tribeId: VIKING, typeId: SMITHY, x: 12, y: -4 }]),
      [VIKING],
    );
    expect(infoOf(SMITHY, house(SMITHY, VIKING))?.flagPoint).toEqual({ x: 12, y: -4 });
    // A type with no flag-point row still resolves - the sign chain just has nothing to anchor on. Its
    // crew enters at the door, which the road tool lights.
    expect(infoOf(FARM, house(FARM, VIKING))).toEqual({ id: 'farm', footprint: FOOTPRINT, entered: true });
  });

  it("resolves each look's own footprint for the same type", () => {
    const { geometryOf, infoOf } = buildingModels([building(PALACE, 'palace')], LOOKS, ir([]), [
      VIKING,
      SARACEN,
      FRANK,
    ]);
    expect(geometryOf(PALACE, house(PALACE, SARACEN))?.footprint).toEqual(SARACEN_BODY);
    expect(infoOf(PALACE, house(PALACE, SARACEN))?.footprint).toEqual(SARACEN_BODY);
    expect(geometryOf(PALACE, house(PALACE, FRANK))?.footprint).toEqual(FOOTPRINT);
  });

  it('gives each tribe its own anchor for the same type, and falls back to the base tribe', () => {
    // The frank tower authors a different mast height on the typeId the viking tower uses, so a
    // building must resolve its anchors through its own skin.
    const { infoOf } = buildingModels(
      [building(TOWER, 'tower_00')],
      LOOKS,
      ir(
        [
          { tribeId: VIKING, typeId: TOWER, x: -6, y: 29 },
          { tribeId: FRANK, typeId: TOWER, x: 4, y: 31 },
        ],
        [
          { tribeId: VIKING, typeId: TOWER, x: -6, y: -239 },
          { tribeId: FRANK, typeId: TOWER, x: -6, y: -180 },
        ],
      ),
      [VIKING, FRANK],
    );
    expect(infoOf(TOWER, house(TOWER, VIKING))?.mastPoint).toEqual({ x: -6, y: -239 });
    expect(infoOf(TOWER, house(TOWER, FRANK))?.mastPoint).toEqual({ x: -6, y: -180 });
    expect(infoOf(TOWER, house(TOWER, FRANK))?.flagPoint).toEqual({ x: 4, y: 31 });
    // A tribe whose art was never loaded draws the base tribe's body, so it takes its anchors too.
    expect(infoOf(TOWER, house(TOWER, UNLOADED))?.mastPoint).toEqual({ x: -6, y: -239 });
  });

  it('gives a tribe drawing its own body no anchor rather than the base tribe pixel offsets', () => {
    // The saracen skins the tower with a body of its own but authors no `gfxsoldierflagpoint`. The
    // viking mast is measured against the viking roof, so borrowing it would hang the flag off this one;
    // the caller's derived anchor is the honest answer.
    const SARACEN_BMD = 'data/engine2d/bin/bobs/ls_houses_saracen.bmd';
    const withSkins: ContentIr = {
      ...ir(
        [{ tribeId: VIKING, typeId: TOWER, x: -6, y: 29 }],
        [{ tribeId: VIKING, typeId: TOWER, x: -6, y: -239 }],
      ),
      buildingBobs: [
        {
          tribeId: SARACEN,
          typeId: TOWER,
          level: 0,
          bmd: SARACEN_BMD,
          paletteName: 'house_saracen01',
          bobId: 90,
        },
      ],
    };
    const { infoOf } = buildingModels([building(TOWER, 'tower_00')], LOOKS, withSkins, [
      VIKING,
      SARACEN,
      FRANK,
    ]);
    expect(infoOf(TOWER, house(TOWER, SARACEN))?.mastPoint).toBeUndefined();
    expect(infoOf(TOWER, house(TOWER, SARACEN))?.flagPoint).toBeUndefined();
    // The frank is loaded but skins no tower, so it draws the base body and its anchors apply.
    expect(infoOf(TOWER, house(TOWER, FRANK))?.mastPoint).toEqual({ x: -6, y: -239 });
    expect(infoOf(TOWER, house(TOWER, FRANK))?.flagPoint).toEqual({ x: -6, y: 29 });
  });

  it('flies a garrison flag from the placed mast of a tower record that authors none', () => {
    const SARACEN_TOWER = 'saracen tower';
    const skin = (tribeId: number) => ({
      tribeId,
      typeId: TOWER,
      level: 0,
      bmd: 'data/engine2d/bin/bobs/ls_houses_saracen.bmd',
      paletteName: 'house_saracen01',
      bobId: 100,
      editName: SARACEN_TOWER,
    });
    const AUTHORED = { tribeId: VIKING, typeId: TOWER, x: -6, y: -239 };
    const { infoOf } = buildingModels(
      [building(TOWER, 'tower_00')],
      LOOKS,
      // The viking row reuses the record name only to prove an authored mast outranks a placed one.
      { ...ir([], [AUTHORED]), buildingBobs: [skin(SARACEN), skin(VIKING)] },
      [VIKING, SARACEN],
    );
    expect(infoOf(TOWER, house(TOWER, SARACEN))?.mastPoint).toEqual({
      ...PLACED_GARRISON_MASTS.get(SARACEN_TOWER),
      replaces: GARRISON_FINIALS.get(SARACEN_TOWER),
    });
    expect(infoOf(TOWER, house(TOWER, VIKING))?.mastPoint).toEqual({ x: AUTHORED.x, y: AUTHORED.y });
  });

  it('keeps the last building when two share a typeId', () => {
    // No schema enforces typeId uniqueness, and the two index rules resolve a duplicate differently
    // (packages/data/test/lookup.test.ts). This index reads last-wins.
    const DUPLICATE = 7;
    const { geometryOf, infoOf } = buildingModels(
      [building(DUPLICATE, 'base'), building(DUPLICATE, 'mod')],
      LOOKS,
      ir([]),
      [VIKING],
    );
    expect(geometryOf(DUPLICATE, house(DUPLICATE, VIKING))?.id).toBe('mod');
    expect(infoOf(DUPLICATE, house(DUPLICATE, VIKING))?.id).toBe('mod');
  });

  it('resolves nothing for an unknown or absent type', () => {
    const { infoOf } = buildingModels([], LOOKS, ir([]), [VIKING]);
    expect(infoOf(7, house(7, VIKING))).toBeUndefined();
    expect(infoOf(undefined, house(7, VIKING))).toBeUndefined();
  });
});
