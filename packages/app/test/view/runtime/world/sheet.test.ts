import type { SimEvent } from '@open-northland/sim';
import { expect, it } from 'vitest';
import type { GrowingSpriteSheet } from '../../../../src/content/sprite-sheet/index.js';
import { bindLookGrowth, standingLooks } from '../../../../src/view/runtime/world/sheet.js';
import { type Ent, snapshotOf } from '../../../support/snapshot.js';

const PLACED_LOOK = 7;
const UPGRADED_LOOK = 9;
const house = (id: number, look: number): Ent => ({
  id,
  components: { Building: { buildingType: 1, look } },
});
const snapshot = snapshotOf([house(5, PLACED_LOOK), house(6, UPGRADED_LOOK), house(8, PLACED_LOOK)]);
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

it('reads the looks the houses of a world stand as', () => {
  expect(standingLooks(snapshot)).toEqual(new Set([PLACED_LOOK, UPGRADED_LOOK]));
});

it('loads the look of each house placed or upgraded, and redraws only when the sheet took one it lacked', async () => {
  const asked: number[][] = [];
  let fresh = true;
  const growLooks: GrowingSpriteSheet['growLooks'] = async (looks) => {
    asked.push([...looks]);
    const bound = fresh;
    fresh = false;
    return bound;
  };
  const sheet = { grow: async () => {}, growLooks } as unknown as GrowingSpriteSheet;
  let grew = 0;
  const onEvents = bindLookGrowth(
    sheet,
    () => snapshot,
    () => grew++,
  );
  const events = [
    { kind: 'buildingPlaced', entity: 5 },
    { kind: 'buildingUpgraded', entity: 6 },
    { kind: 'buildingDestroyed', entity: 8 },
  ] as unknown as SimEvent[];
  onEvents(events);
  onEvents([]);
  onEvents(events);
  await settle();
  expect(asked).toEqual([
    [PLACED_LOOK, UPGRADED_LOOK],
    [PLACED_LOOK, UPGRADED_LOOK],
  ]);
  expect(grew).toBe(1);
});
