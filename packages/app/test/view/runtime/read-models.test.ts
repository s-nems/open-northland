import type { Simulation } from '@open-northland/sim';
import { describe, expect, it } from 'vitest';
import type { LookSignAnchors } from '../../../src/content/building-gfx/index.js';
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

const VIKING = 1;
const SARACEN = 4;
const PALACE = 20;
const TOWER = 40;
const SARACEN_BODY = {
  blocked: [{ dx: 0, dy: 0 }],
  familyBody: [{ dx: 0, dy: 0 }],
  reserved: [],
  workArea: [],
};

/** One look per type and tribe the tests ask for. */
const LOOKS: HouseLooks = [
  ...[1, 2, 7, 23, 31, PALACE, TOWER].map((typeId) => [typeId, VIKING] as const),
  [PALACE, SARACEN],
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
const NO_ANCHORS: LookSignAnchors = () => ({});

describe('view building models', () => {
  it("carries the sign anchors of the house's look at its level, asked once per type, look and level", () => {
    const SMITHY = 23;
    const FARM = 31;
    const crewed = { ...building(FARM, 'farm'), workers: [{ jobType: 1, count: 4 }] };
    const asked: [number, number | undefined][] = [];
    const STAGE = 1;
    const anchorsOf: LookSignAnchors = (look, level) => {
      asked.push([look, level]);
      return look === house(SMITHY, VIKING).look ? { flagPoint: { x: 12, y: -4 + (level ?? 0) } } : {};
    };
    const { infoOf } = buildingModels([building(SMITHY, 'smithy'), crewed], LOOKS, anchorsOf);
    expect(infoOf(SMITHY, house(SMITHY, VIKING), 0)?.flagPoint).toEqual({ x: 12, y: -4 });
    expect(infoOf(SMITHY, house(SMITHY, VIKING), STAGE)?.flagPoint).toEqual({ x: 12, y: -4 + STAGE });
    expect(infoOf(SMITHY, house(SMITHY, VIKING), 0)).toBe(infoOf(SMITHY, house(SMITHY, VIKING), 0));
    // A type with no flag-point row still resolves - the sign chain just has nothing to anchor on. Its
    // crew enters at the door, which the road tool lights.
    expect(infoOf(FARM, house(FARM, VIKING), 0)).toEqual({ id: 'farm', footprint: FOOTPRINT, entered: true });
    expect(asked).toEqual([
      [house(SMITHY, VIKING).look, 0],
      [house(SMITHY, VIKING).look, STAGE],
      [house(FARM, VIKING).look, 0],
    ]);
  });

  it("resolves each look's own footprint for the same type", () => {
    const { geometryOf, infoOf } = buildingModels([building(PALACE, 'palace')], LOOKS, NO_ANCHORS);
    expect(geometryOf(PALACE, house(PALACE, SARACEN))?.footprint).toEqual(SARACEN_BODY);
    expect(infoOf(PALACE, house(PALACE, SARACEN), 0)?.footprint).toEqual(SARACEN_BODY);
    expect(geometryOf(PALACE, house(PALACE, VIKING))?.footprint).toEqual(FOOTPRINT);
  });

  it('keeps the last building when two share a typeId', () => {
    // No schema enforces typeId uniqueness, and the two index rules resolve a duplicate differently
    // (packages/data/test/lookup.test.ts). This index reads last-wins.
    const DUPLICATE = 7;
    const { geometryOf, infoOf } = buildingModels(
      [building(DUPLICATE, 'base'), building(DUPLICATE, 'mod')],
      LOOKS,
      NO_ANCHORS,
    );
    expect(geometryOf(DUPLICATE, house(DUPLICATE, VIKING))?.id).toBe('mod');
    expect(infoOf(DUPLICATE, house(DUPLICATE, VIKING), 0)?.id).toBe('mod');
  });

  it('resolves nothing for an unknown or absent type', () => {
    const { infoOf } = buildingModels([], LOOKS, NO_ANCHORS);
    expect(infoOf(7, house(7, VIKING), 0)).toBeUndefined();
    expect(infoOf(undefined, house(7, VIKING), 0)).toBeUndefined();
  });
});
