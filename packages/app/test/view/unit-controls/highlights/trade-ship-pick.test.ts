import { describe, expect, it } from 'vitest';
import { type Ent, snapshotOf } from '../../../../../world/test/support/snapshot.js';
import { tradeShipPick } from '../../../../src/view/unit-controls/highlights/index.js';

const TRADER = 1;
const FREE_SHIP = 10;
const CART = 12;

const vehicle = (id: number): Ent => ({ id, components: { Vehicle: { vehicleType: 1 } } });

describe('tradeShipPick', () => {
  it('lights what the rule takes and leaves the rest unjudged', () => {
    const snap = snapshotOf([{ id: TRADER, components: {} }, vehicle(FREE_SHIP), vehicle(CART)]);

    expect(tradeShipPick.highlight(snap, TRADER, (_trader, ship) => ship === FREE_SHIP)).toEqual([
      { id: FREE_SHIP, tone: 'candidate' },
    ]);
  });
});
