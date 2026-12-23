import { describe, expect, it } from 'vitest';
import { BerryBush, CurrentAtomic, MoveGoal, Position } from '../../../../src/components/index.js';
import type { Entity } from '../../../../src/ecs/world.js';
import { type Fixed, fx, Simulation } from '../../../../src/index.js';
import { positionOfNode } from '../../../../src/nav/halfcell.js';
import {
  atomicSystem,
  BERRY_STAGE_TICKS,
  berryGrowthSystem,
  NEED_DRAIN_UNITS_PER_TICK,
  needBar,
  plannerSystem,
} from '../../../../src/systems/index.js';
import { clearNavState } from '../../../../src/systems/movement/nav-state.js';
import { testContent } from '../../../fixtures/content.js';
import { nextTickCtxOf } from '../../../fixtures/context.js';
import {
  cellOf,
  ctxOf,
  grassMap,
  justAbove,
  NEED_DRIVE_THRESHOLD,
  needsSettlerAt,
} from '../../../fixtures/needs.js';
import { needsOf, setNeeds } from '../../../fixtures/settler.js';
import { grassNodeMap } from '../../../fixtures/terrain.js';

/** The fixture eat clip's length, and the one `event 3 2 +4000` meal it pays out. */
const EAT_CLIP_TICKS = 5;
const MEAL: Fixed = needBar(4000);
const DRAIN: Fixed = needBar(NEED_DRAIN_UNITS_PER_TICK);
// Just over the drive threshold - a settler this hungry seeks food before any work.
const HUNGRY: Fixed = justAbove(NEED_DRIVE_THRESHOLD);
/** Ticks between two runs of the landscape growth trigger, each over the next map section. */
const GROWTH_RUN_TICKS = 24;
/** Longer than any idle beat, so a standing settler re-plans within it. */
const IDLE_BEAT_BUDGET_TICKS = 400;

function settlerAt(sim: Simulation, x: number, y: number, hunger: Fixed): Entity {
  return needsSettlerAt(sim, x, y, { hunger });
}

/** A berry bush at (x,y), ripe by default. */
function bushAt(
  sim: Simulation,
  x: number,
  y: number,
  stage: 'bare' | 'flowering' | 'ripe' = 'ripe',
): Entity {
  const e = sim.world.create();
  sim.world.add(e, Position, { x: fx.fromInt(x), y: fx.fromInt(y) });
  sim.world.add(e, BerryBush, { stage });
  return e;
}

describe('forageDrive - the planner choosing to forage a wild bush', () => {
  it('walks to a bush past the goods reach when no store feeds it', () => {
    const sim = new Simulation({ seed: 1, content: testContent(), map: grassMap(40, 1) });
    const settler = settlerAt(sim, 0, 0, HUNGRY);
    bushAt(sim, 33, 0); // 66 map points: past the 40 of the goods reach

    plannerSystem(sim.world, ctxOf(sim));

    expect(sim.world.get(settler, MoveGoal).cell).toBe(cellOf(sim, 33, 0));
  });
});

describe('forage atomic + regrow (AtomicSystem, BerryGrowthSystem)', () => {
  it('picks the serving as the meal starts, and the clip feeds the forager', () => {
    const sim = new Simulation({ seed: 1, content: testContent(), map: grassMap(3, 1) });
    const settler = settlerAt(sim, 0, 0, HUNGRY);
    const bush = bushAt(sim, 0, 0);

    plannerSystem(sim.world, ctxOf(sim));

    expect(sim.world.get(bush, BerryBush).stage).toBe('bare');
    expect(sim.events.current().some((e) => e.kind === 'berryForaged')).toBe(true);
    expect(needsOf(sim, settler).hunger).toBe(HUNGRY);

    for (let i = 0; i < EAT_CLIP_TICKS; i++) atomicSystem(sim.world, nextTickCtxOf(sim));

    // One berry is a partial meal, worth the same as a stored one (observed original).
    expect(needsOf(sim, settler).hunger).toBe(fx.sub(HUNGRY, MEAL));
    expect(sim.world.has(settler, CurrentAtomic)).toBe(false);
  });

  it('feeds one forager from a bush two hungry settlers stand on', () => {
    const sim = new Simulation({ seed: 1, content: testContent(), map: grassMap(3, 1) });
    const first = settlerAt(sim, 0, 0, HUNGRY);
    const second = settlerAt(sim, 0, 0, HUNGRY);
    bushAt(sim, 0, 0);

    plannerSystem(sim.world, ctxOf(sim));
    // The planner sees the second again each tick of the first's clip.
    for (let i = 0; i < EAT_CLIP_TICKS; i++) {
      const ctx = nextTickCtxOf(sim);
      atomicSystem(sim.world, ctx);
      plannerSystem(sim.world, ctx);
    }

    const fed = [first, second].filter((e) => needsOf(sim, e).hunger < HUNGRY);
    expect(fed).toEqual([first]);
  });

  it('leaves a bush another forager is walking to', () => {
    const sim = new Simulation({ seed: 1, content: testContent(), map: grassMap(6, 1) });
    const first = settlerAt(sim, 0, 0, HUNGRY);
    const second = settlerAt(sim, 0, 0, HUNGRY);
    bushAt(sim, 2, 0);
    bushAt(sim, 4, 0);

    plannerSystem(sim.world, ctxOf(sim));

    expect(sim.world.get(first, MoveGoal).cell).toBe(cellOf(sim, 2, 0));
    expect(sim.world.get(second, MoveGoal).cell).toBe(cellOf(sim, 4, 0));
  });

  it('frees the bush once its forager gives the walk up', () => {
    const sim = new Simulation({ seed: 1, content: testContent(), map: grassMap(6, 1) });
    const first = settlerAt(sim, 0, 0, HUNGRY);
    const second = settlerAt(sim, 0, 0, HUNGRY);
    bushAt(sim, 2, 0);
    plannerSystem(sim.world, ctxOf(sim));
    expect(sim.world.has(second, MoveGoal)).toBe(false);

    setNeeds(sim, first, { hunger: fx.fromInt(0) });
    clearNavState(sim.world, first);
    // The second stands idle and looks again on its idle beat.
    for (let i = 0; i < IDLE_BEAT_BUDGET_TICKS && !sim.world.has(second, MoveGoal); i++) {
      plannerSystem(sim.world, nextTickCtxOf(sim));
    }

    expect(sim.world.get(second, MoveGoal).cell).toBe(cellOf(sim, 2, 0));
  });

  it('a bare bush grows one stage per growth run over its section: flowering, then ripe a period later', () => {
    const sim = new Simulation({ seed: 1, content: testContent(), map: grassNodeMap(20, 20) });
    const bush = sim.world.create();
    sim.world.add(bush, Position, positionOfNode(0, 0));
    sim.world.add(bush, BerryBush, { stage: 'bare' });
    const stageAfterRun = (tick: number) => {
      berryGrowthSystem(sim.world, { ...ctxOf(sim), tick });
      return sim.world.get(bush, BerryBush).stage;
    };

    // Node (0, 0) is the first section, run on every whole growth period.
    expect(stageAfterRun(BERRY_STAGE_TICKS - GROWTH_RUN_TICKS)).toBe('bare');
    expect(stageAfterRun(BERRY_STAGE_TICKS)).toBe('flowering');
    expect(sim.snapshot().events).toContainEqual(expect.objectContaining({ kind: 'berryBushGrew', bush }));
    expect(stageAfterRun(2 * BERRY_STAGE_TICKS - GROWTH_RUN_TICKS)).toBe('flowering');
    expect(stageAfterRun(2 * BERRY_STAGE_TICKS)).toBe('ripe');
    expect(stageAfterRun(3 * BERRY_STAGE_TICKS)).toBe('ripe');
  });
});

describe('forage drive - closing the rise→forage→relief loop through the real schedule', () => {
  it('a settler beside a bush gets hungry, forages, a meal comes off its bar, and the bush regrows', () => {
    const sim = new Simulation({ seed: 3, content: testContent(), map: grassMap(3, 1) });
    const settler = settlerAt(sim, 0, 0, NEED_DRIVE_THRESHOLD);
    const bush = bushAt(sim, 1, 0); // one tile over

    let wentBare = false;
    let peakHunger = needsOf(sim, settler).hunger;
    let troughHunger = peakHunger;
    for (let i = 0; i < 400; i++) {
      sim.step();
      const h = needsOf(sim, settler).hunger;
      if (h > peakHunger) peakHunger = h;
      if (h < troughHunger) troughHunger = h;
      if (sim.world.get(bush, BerryBush).stage !== 'ripe') wentBare = true;
    }

    // The loop closed: hunger rose, the settler foraged, and a berry's worth came off the bar (the
    // tick's own rise may land alongside the meal).
    const oneMealBelowPeak = fx.sub(peakHunger, fx.sub(MEAL, DRAIN));
    expect(troughHunger).toBeLessThanOrEqual(oneMealBelowPeak);
    expect(troughHunger).toBeGreaterThan(fx.fromInt(0)); // a berry is a partial refill, never a reset
    expect(wentBare).toBe(true); // the bush was actually eaten off (not conjured food)
    expect(sim.checkInvariants()).toEqual([]);
  });
});
