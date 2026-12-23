import { describe, expect, it } from 'vitest';
import {
  Equipment,
  type EquipmentSlot,
  MISC_EQUIP_SLOTS,
  Owner,
  playerLedger,
} from '../../../src/components/index.js';
import { fx, ONE, ULP, ZERO } from '../../../src/core/fixed.js';
import type { Entity } from '../../../src/ecs/world.js';
import { Simulation } from '../../../src/index.js';
import { applyEquipWear, wearStepOf, wearWornBoots } from '../../../src/systems/equipment/index.js';
import { testContent } from '../../fixtures/content.js';
import { ctxOf } from '../../fixtures/context.js';

// The wear seam: a wearing item spends its content-rated `uses` in divCeil steps and breaks (slot
// clears) at ONE. Fixture goods: shoes 8 (10000 uses), tool_wooden 11 (100), mead 13 (2 sips),
// sword 9 (permanent - no uses).

const SHOES = 8;
const WEARER_PLAYER = 1;

function simWithWearer(): { sim: Simulation; e: Entity } {
  const sim = new Simulation({ seed: 1, content: testContent() });
  const e = sim.world.create();
  sim.world.add(e, Equipment, {
    boots: null,
    tool: null,
    weapon: null,
    armor: null,
    misc: new Array<EquipmentSlot | null>(MISC_EQUIP_SLOTS).fill(null),
  });
  return { sim, e };
}

describe('equipment wear', () => {
  it('keeps wearing an authored boot rating whose individual points are smaller than one ULP', () => {
    const { sim, e } = simWithWearer();
    const content = testContent();
    const ctx = {
      ...ctxOf(sim),
      content: {
        ...content,
        goods: content.goods.map((good) =>
          good.typeId === SHOES
            ? { ...good, equip: { ...good.equip, category: 'boots' as const, wears: true, uses: 100000 } }
            : good,
        ),
      },
    };
    sim.world.mut(e, Equipment).boots = { goodType: SHOES, degreeOfUse: ZERO };
    for (let i = 0; i < 1000; i++) wearWornBoots(sim.world, ctx, e, 1, false);
    expect(sim.world.get(e, Equipment).boots?.degreeOfUse).toBeGreaterThan(ZERO);
    sim.world.mut(e, Equipment).boots = {
      goodType: SHOES,
      degreeOfUse: fx.sub(ONE, ULP),
    };
    wearWornBoots(sim.world, ctx, e, 1, false);
    expect(sim.world.get(e, Equipment).boots).toBeNull();
  });

  it("accrues wear on a direct slot and breaks the item at ONE, consumed for the wearer's owner", () => {
    const { sim, e } = simWithWearer();
    sim.world.add(e, Owner, { player: WEARER_PLAYER });
    const ctx = ctxOf(sim);
    const eq = sim.world.mut(e, Equipment);
    eq.boots = { goodType: SHOES, degreeOfUse: fx.fromInt(0) };
    const step = wearStepOf(ctx, SHOES);
    applyEquipWear(sim.world, e, 'boots', 0, step);
    expect(eq.boots).toEqual({ goodType: SHOES, degreeOfUse: step });
    eq.boots = { goodType: SHOES, degreeOfUse: fx.sub(ONE, step) }; // one use left on the rating
    applyEquipWear(sim.world, e, 'boots', 0, step);
    expect(eq.boots).toBeNull(); // the last rated use breaks the pair
    expect(playerLedger(sim.world, WEARER_PLAYER).goodsConsumed).toEqual(new Map([[SHOES, 1]]));
  });
});
