import { describe, expect, it } from 'vitest';
import { Settler } from '../../../../../src/components/index.js';
import { minutesToTicks } from '../../../../../src/systems/computer-player/game-phase.js';
import {
  colonySettlersOf,
  colonyState,
  colonyWorld,
  huntingColonyContent,
  mooredShip,
  SMALL_SHIP,
  stepUntil,
} from '../../../../fixtures/colony-islands.js';
import { HUNTER } from '../../support.js';

const SITE_DUE_TICKS = minutesToTicks(2);
const SCOUT_DUE_TICKS = minutesToTicks(12);
const SECOND_SHIP_AT = { x: 90, y: 100 };
const FOUND_DUE_TICKS = minutesToTicks(16);
const GATHER_DUE_TICKS = minutesToTicks(4);
const SEED = 7;

describe('a running colony', () => {
  it('puts no man on the hunter seat where no game is left, and sets him to other work', () => {
    const sim = colonyWorld(SEED, huntingColonyContent());
    stepUntil(sim, SITE_DUE_TICKS, () => colonyState(sim) !== undefined);
    mooredShip(sim);
    stepUntil(sim, SCOUT_DUE_TICKS, () => colonyState(sim)?.phase === 'fittingOut');
    mooredShip(sim, SMALL_SHIP, SECOND_SHIP_AT);
    expect(stepUntil(sim, FOUND_DUE_TICKS, () => colonyState(sim)?.phase === 'running')).toBe(true);
    stepUntil(sim, GATHER_DUE_TICKS, () => false);
    expect(colonySettlersOf(sim).filter((e) => sim.world.get(e, Settler).jobType === HUNTER)).toEqual([]);
  });
});
