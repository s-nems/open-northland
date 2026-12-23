import { BUILDING_HOME_00 } from '@open-northland/content/catalog/ids/index';
import { components, type Entity, ONE, Simulation } from '@open-northland/sim';
import { HUMAN_PLAYER, PRIMARY_TRIBE } from '@open-northland/world/game/rules';
import { sandboxContent } from '@open-northland/world/game/sandbox/index';
import { describe, expect, it } from 'vitest';
import { standingHouse } from '../../../../../sim/test/fixtures/buildings.js';
import { type TradeStances, tradeRefusal } from '../../../../src/view/unit-controls/orders/trade-refusal.js';

const NEIGHBOUR = HUMAN_PLAYER + 1;
const TRADES = true;

function houseOf(sim: Simulation, player: number): Entity {
  const e = sim.world.create();
  sim.world.add(e, components.Position, { x: ONE, y: ONE });
  sim.world.add(e, components.Building, {
    ...standingHouse(sim.content, BUILDING_HOME_00, PRIMARY_TRIBE),
    built: ONE,
    level: 0,
  });
  sim.world.add(e, components.Owner, { player });
  return e;
}

const stances = (yours: TradeStances['yours'], theirs: TradeStances['theirs']) => (): TradeStances => ({
  yours,
  theirs,
});

describe('a refused trade stop', () => {
  it('names the tribe whose house the stances keep off the route', () => {
    const sim = new Simulation({ seed: 1, content: sandboxContent() });
    const post = houseOf(sim, NEIGHBOUR);

    const refusal = tradeRefusal(sim.snapshot(), post, HUMAN_PLAYER, TRADES, stances('friend', 'enemy'));

    expect(refusal?.owner).toBe(NEIGHBOUR);
    expect(refusal?.at).not.toBeNull();
  });
});
