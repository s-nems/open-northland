import { describe, expect, it } from 'vitest';
import {
  Owner,
  Production,
  playerLedger,
  Stockpile,
  setCustomRules,
} from '../../../../../src/components/index.js';
import { Simulation } from '../../../../../src/index.js';
import { productionSystem } from '../../../../../src/systems/index.js';
import { testContent } from '../../../../fixtures/content.js';
import { nextTickCtxOf } from '../../../../fixtures/context.js';
import { CYCLE_TICKS, PLANK, sawmill, spawnSettler, WOOD, WOODCUTTER } from './support.js';

/** A production cost and a work slowdown the lobby offers. */
const TRIPLE_COST = 3;
const DOUBLE_PLAYS = 2;
const MILL_OWNER = 2;

describe('productionSystem - cycle lifecycle', () => {
  it('consumes the input at cycle start and produces the output on the duration-th tick', () => {
    const sim = new Simulation({ seed: 1, content: testContent() });
    const { mill } = sawmill(sim, [
      [WOOD, 3],
      [PLANK, 0],
    ]);

    // Tick 1: starts a cycle - input consumed immediately, no Production-advance yet (begins next tick).
    productionSystem(sim.world, nextTickCtxOf(sim));
    expect(sim.world.get(mill, Stockpile).amounts.get(WOOD)).toBe(2); // one wood reserved/consumed
    expect(sim.world.get(mill, Stockpile).amounts.get(PLANK)).toBe(0); // no output until completion
    expect(sim.world.has(mill, Production)).toBe(true);

    // Ticks 2..CYCLE_TICKS: the cycle advances (elapsed 1..CYCLE_TICKS-1) - still producing.
    for (let t = 2; t <= CYCLE_TICKS; t++) {
      productionSystem(sim.world, nextTickCtxOf(sim));
      expect(sim.world.get(mill, Stockpile).amounts.get(PLANK)).toBe(0); // no output mid-cycle
    }
    // Tick CYCLE_TICKS+1: the CYCLE_TICKS-th advance completes (elapsed reaches duration) - +1 plank,
    // Production removed; then - wood still available - a fresh cycle starts the same tick.
    productionSystem(sim.world, nextTickCtxOf(sim));
    expect(sim.world.get(mill, Stockpile).amounts.get(PLANK)).toBe(1);
    expect(sim.world.get(mill, Stockpile).amounts.get(WOOD)).toBe(1); // 2nd cycle consumed another
    expect(sim.world.has(mill, Production)).toBe(true); // new cycle running
  });

  it('takes the production cost times each input once a batch, however often the slowdown replays it', () => {
    const sim = new Simulation({ seed: 1, content: testContent() });
    setCustomRules(sim.world, { productionCostFactor: TRIPLE_COST, workSlowdownFactor: DOUBLE_PLAYS });
    const { mill } = sawmill(sim, [
      [WOOD, 2 * TRIPLE_COST],
      [PLANK, 0],
    ]);
    const held = (good: number): number => sim.world.get(mill, Stockpile).amounts.get(good) ?? 0;
    productionSystem(sim.world, nextTickCtxOf(sim));
    expect(held(WOOD)).toBe(TRIPLE_COST);
    // Both plays of the first batch run on the wood it took at its start.
    for (let t = 0; held(PLANK) === 0 && t <= CYCLE_TICKS * DOUBLE_PLAYS; t++) {
      expect(held(WOOD)).toBe(TRIPLE_COST);
      productionSystem(sim.world, nextTickCtxOf(sim));
    }
    // One plank a batch, and the next batch takes the rest.
    expect(held(PLANK)).toBe(1);
    expect(held(WOOD)).toBe(0);
  });

  it("counts a cycle's input consumed and its output produced for the workplace's owner", () => {
    const sim = new Simulation({ seed: 1, content: testContent() });
    // The plank recipe is the owner's technology: its own woodcutter enables it.
    const enabler = spawnSettler(sim, WOODCUTTER, 9, 9);
    const { mill, worker } = sawmill(sim, [[WOOD, 1]], true, false);
    for (const e of [enabler, mill, worker]) if (e !== null) sim.world.add(e, Owner, { player: MILL_OWNER });
    for (let t = 0; t <= CYCLE_TICKS; t++) productionSystem(sim.world, nextTickCtxOf(sim));
    const ledger = playerLedger(sim.world, MILL_OWNER);
    expect(ledger.goodsConsumed).toEqual(new Map([[WOOD, 1]]));
    expect(ledger.goodsProduced).toEqual(new Map([[PLANK, 1]]));
  });
});
