import type { WorldSnapshot } from '@open-northland/sim';
import { fixedViewerSeat, switchableViewerSeat } from '@open-northland/world/game/viewer-seat';
import { describe, expect, it } from 'vitest';
import { createForeignFlags } from '../../src/view/foreign-flags.js';

const OWN = 0;
const OTHER = 1;
const OWN_FLAG = 10;
const OTHER_FLAG = 11;
const CARRIER_FLAG = 12;
const STRAY_FLAG = 13;
const RALLY_FLAG = 14;

const holder = (id: number, flag: number, binding: 'WorkFlag' | 'HaulFlag', player?: number) => ({
  id,
  components: {
    ...(player === undefined ? {} : { Owner: { player } }),
    [binding]: { flag, radius: 1 },
  },
});

function snapshot(): WorldSnapshot {
  return {
    tick: 0,
    events: [],
    entities: [
      { id: OWN_FLAG, components: { DeliveryFlag: {} } },
      { id: OTHER_FLAG, components: { DeliveryFlag: {} } },
      { id: CARRIER_FLAG, components: { DeliveryFlag: {} } },
      { id: STRAY_FLAG, components: { DeliveryFlag: {} } },
      holder(20, OWN_FLAG, 'WorkFlag', OWN),
      holder(21, OTHER_FLAG, 'WorkFlag', OTHER),
      holder(22, CARRIER_FLAG, 'HaulFlag', OTHER),
      holder(23, STRAY_FLAG, 'WorkFlag'),
    ],
  };
}

describe('foreign work flags', () => {
  it("hides another seat's gatherer and carrier flags, never the viewer's own or an ownerless one", () => {
    const hidden = createForeignFlags(fixedViewerSeat(OWN))(snapshot());
    expect(hidden).toEqual(new Set([OTHER_FLAG, CARRIER_FLAG]));
  });

  it("never draws a barracks' rally flag as a sprite, its owner's included: the banner stands for it", () => {
    const world = snapshot();
    const withRally: WorldSnapshot = {
      ...world,
      entities: [
        ...world.entities,
        { id: RALLY_FLAG, components: { DeliveryFlag: {} } },
        { id: 30, components: { Owner: { player: OWN }, RallyPoint: { flag: RALLY_FLAG } } },
      ],
    };
    expect(createForeignFlags(fixedViewerSeat(OWN))(withRally).has(RALLY_FLAG)).toBe(true);
    expect(createForeignFlags(switchableViewerSeat(null))(withRally).has(RALLY_FLAG)).toBe(true);
  });
});
