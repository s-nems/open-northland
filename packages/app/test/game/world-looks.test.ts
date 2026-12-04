import { BUILDING_KIND } from '@open-northland/data';
import { describe, expect, it } from 'vitest';
import { type LookLoadRows, worldLooks } from '../../src/game/world-looks.js';

const VIKING = 1;
const FRANK = 2;
const HOME = 2;
const WALL = 56;
const PYRAMID = 53;
const [VIKING_HOME, FRANK_HOME, WALL_LOOK, PYRAMID_LOOK] = [0, 1, 2, 3];

const look = (set: string, typeId: number) => ({ set, typeId });
/** Only the fields the choice reads. */
const rows = {
  tribes: [
    { typeId: VIKING, buildingSet: 'viking' },
    { typeId: FRANK, buildingSet: 'frank' },
  ],
  buildingSets: [
    { id: 'viking', nation: VIKING },
    { id: 'frank', nation: FRANK },
    { id: 'walls' },
    { id: 'wonders' },
  ],
  buildings: [
    { typeId: HOME, kind: BUILDING_KIND.home },
    { typeId: WALL, kind: BUILDING_KIND.workplace },
    { typeId: PYRAMID, kind: BUILDING_KIND.wonder },
  ],
  buildingLooks: [look('viking', HOME), look('frank', HOME), look('walls', WALL), look('wonders', PYRAMID)],
} as unknown as LookLoadRows;

describe('worldLooks', () => {
  it("loads the looks of the fielded nations' sets and of the shared sets, a wonder only where one stands", () => {
    expect(worldLooks(rows, [FRANK], [])).toEqual(new Set([FRANK_HOME, WALL_LOOK]));
    expect(worldLooks(rows, [FRANK], [PYRAMID_LOOK, VIKING_HOME])).toEqual(
      new Set([PYRAMID_LOOK, VIKING_HOME, FRANK_HOME, WALL_LOOK]),
    );
  });

  it('loads every wonder when asked to, as the admin tools place any', () => {
    expect(worldLooks(rows, [VIKING], [], true)).toEqual(new Set([VIKING_HOME, WALL_LOOK, PYRAMID_LOOK]));
  });
});
