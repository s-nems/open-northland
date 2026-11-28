import type { ContentSet } from '@open-northland/data';
import { describe, expect, it } from 'vitest';
import {
  ActionPace,
  AtomicClock,
  atomicElapsed,
  CurrentAtomic,
  DeferredOrder,
  IdleStand,
  JobAssignment,
  Owner,
  PlayerOrder,
  Production,
  Resting,
  removeCurrentAtomic,
  Stockpile,
} from '../../../../src/components/index.js';
import type { Entity } from '../../../../src/ecs/world.js';
import { playerCommand, Simulation } from '../../../../src/index.js';
import {
  atomicSystem,
  plannerSystem,
  productionSystem,
  type SystemContext,
} from '../../../../src/systems/index.js';
import { startCraftAtomic } from '../../../../src/systems/settlers/drives/economy/workshop/craft.js';
import {
  IDLE_REPLAN_PERIOD_TICKS,
  idleReplanDue,
  wakeIdle,
} from '../../../../src/systems/settlers/planner/idle-replan.js';
import { testContent } from '../../../fixtures/content.js';
import { batchTicks, fixtureTick, nextTickCtxOf } from '../../../fixtures/context.js';
import { justAbove, NEED_DRIVE_THRESHOLD } from '../../../fixtures/needs.js';
import { setNeeds } from '../../../fixtures/settler.js';
import {
  buildingAt,
  CARPENTER,
  ctxOf,
  grassMap,
  KITCHEN,
  PLANK,
  settlerAt,
  TWIN_MILL,
  WOOD,
} from './producer-supply/support.js';

/**
 * The craft clip a workshop operator performs while its batch runs - what the render draws a baker doing
 * inside his bakery. The clip is a view of the workplace's batch: it carries the product's
 * `atomicForProduction` id and the batch's own clock, and applies nothing of its own, since the goods
 * still land through the production system.
 */

/** The fixture kitchen's ware (`bread` = good 7, `atomicForProduction 47`) and its recipe time. */
const BREAD = 7;
const PRODUCE_BREAD_ATOMIC = 47;
const KITCHEN_RECIPE_TICKS = 20;

interface Shop {
  readonly sim: Simulation;
  readonly shop: Entity;
  readonly cook: Entity;
}

/** The twin mill's recipe time (fixture 8: 1 wood -> 1 plank). */
const TWIN_MILL_RECIPE_TICKS = 20;
/** A stand-in production atomic for plank, which the golden slice deliberately leaves unbound. */
const PRODUCE_PLANK_ATOMIC = 47;

/** The fixture content with plank made a craft ware, so a two-seat workshop can be watched at work. */
function craftablePlankContent(): ContentSet {
  const base = testContent();
  return {
    ...base,
    goods: base.goods.map((g) =>
      g.typeId === PLANK ? { ...g, atomics: { ...g.atomics, produce: PRODUCE_PLANK_ATOMIC } } : g,
    ),
  };
}

/** The animation event type of a sound cue, and the bank's `logicSoundType` of the baker's long shovel. */
const PLAY_SOUND_FX = 34;
const BAKER_SHOVEL_LONG = 14;
/** The bread clip's frames, and the frame its shovel sounds on. */
const BAKE_CLIP_TICKS = 12;
const SHOVEL_FRAME = 4;

/** The fixture content with the bread clip bound to the cook's trade, authoring one shovel cue. */
function soundingBreadContent(): ContentSet {
  const base = testContent();
  return {
    ...base,
    tribes: base.tribes.map((t) => ({
      ...t,
      atomicBindings: [
        ...t.atomicBindings,
        { jobType: CARPENTER, atomicId: PRODUCE_BREAD_ATOMIC, animation: 'bake' },
      ],
    })),
    atomicAnimations: [
      ...base.atomicAnimations,
      {
        id: 'bake',
        name: 'bake',
        length: BAKE_CLIP_TICKS,
        interruptible: true,
        events: [{ at: SHOVEL_FRAME, type: PLAY_SOUND_FX, value: BAKER_SHOVEL_LONG, extended: false }],
      },
    ],
  };
}

/** A staffed kitchen holding `stock` wood, with its operator standing on the door. */
function staffedKitchen(stock: number, content: ContentSet = testContent()): Shop {
  const sim = new Simulation({ seed: 1, content, map: grassMap(4, 1) });
  const shop = buildingAt(sim, KITCHEN, 1, 0, stock > 0 ? [[WOOD, stock]] : []);
  const cook = settlerAt(sim, 1, 0, CARPENTER, shop);
  return { sim, shop, cook };
}

/** One whole tick of the three systems this mechanic spans, in `SYSTEM_ORDER`. */
function tick({ sim }: Shop): void {
  const ctx = nextTickCtxOf(sim);
  plannerSystem(sim.world, ctx);
  atomicSystem(sim.world, ctx);
  productionSystem(sim.world, ctx);
}

describe('a workshop operator performing its craft', () => {
  it('takes up the product’s production atomic once a batch is in flight, clocked by that batch', () => {
    const shop = staffedKitchen(2);
    // The seat claim steps the cook inside; production then starts the batch it will perform.
    tick(shop);
    expect(shop.sim.world.has(shop.cook, CurrentAtomic)).toBe(false); // nothing in flight to perform yet
    expect(shop.sim.world.get(shop.cook, Resting).at).toBe(shop.shop);

    plannerSystem(shop.sim.world, ctxOf(shop.sim));
    const atomic = shop.sim.world.get(shop.cook, CurrentAtomic);
    expect(atomic.atomicId).toBe(PRODUCE_BREAD_ATOMIC);
    expect(atomic.effect).toEqual({ kind: 'produce', recipeOutput: BREAD });
    expect(atomic.targetEntity).toBe(shop.shop);
    expect(atomic.duration).toBe(KITCHEN_RECIPE_TICKS);
    // The cook stays inside its workplace while performing; the render decides what that looks like.
    expect(shop.sim.world.get(shop.cook, Resting).at).toBe(shop.shop);
  });

  it('follows the batch clock instead of restarting whenever the planner re-runs', () => {
    const shop = staffedKitchen(2);
    for (let i = 0; i < 4; i++) tick(shop);
    // The clip starts on the batch's own progress and the executor advances it in step with the batch,
    // rather than back at frame zero whenever the crew re-plans.
    const elapsed = batchTicks(shop.sim, shop.shop);
    expect(elapsed).toBe(3);
    expect(atomicElapsed(shop.sim.world.get(shop.cook, AtomicClock), fixtureTick(shop.sim))).toBe(elapsed);
  });

  it('performs nothing while the shop is starved, leaving the operator waiting inside', () => {
    const shop = staffedKitchen(0);
    for (let i = 0; i < 3; i++) tick(shop);
    expect(shop.sim.world.has(shop.shop, Production)).toBe(false);
    expect(shop.sim.world.has(shop.cook, CurrentAtomic)).toBe(false);
    expect(shop.sim.world.get(shop.cook, Resting).at).toBe(shop.shop);
  });

  it('leaves the goods to the production system: the clip itself deposits nothing', () => {
    const shop = staffedKitchen(1);
    const bread = (): number => shop.sim.world.get(shop.shop, Stockpile).amounts.get(BREAD) ?? 0;
    for (let i = 0; i < KITCHEN_RECIPE_TICKS; i++) tick(shop);
    expect(bread()).toBe(0); // the batch has not run its whole time yet
    tick(shop);
    expect(bread()).toBe(1);
    // With the input spent and the batch banked, nothing is left to perform.
    tick(shop);
    expect(shop.sim.world.has(shop.cook, CurrentAtomic)).toBe(false);
  });

  it("sounds the clip's own cues once a batch, on the batch's clock", () => {
    const shop = staffedKitchen(2, soundingBreadContent());
    const batchTicksAtCue: number[] = [];
    for (let i = 0; i < 3 * BAKE_CLIP_TICKS; i++) {
      shop.sim.events.clear();
      tick(shop);
      for (const ev of shop.sim.events.current()) {
        if (ev.kind !== 'atomicSound') continue;
        expect(ev).toMatchObject({ entity: shop.cook, soundType: BAKER_SHOVEL_LONG });
        batchTicksAtCue.push(batchTicks(shop.sim, shop.shop) ?? -1);
      }
    }
    // A frame sounds on the tick after it, as on any clip; each of the two loaves sounds it once.
    expect(batchTicksAtCue).toEqual([SHOVEL_FRAME + 1, SHOVEL_FRAME + 1]);
  });

  it('runs a batch at its operator’s own pace, the clip and its cue compressed to fit', () => {
    const shop = staffedKitchen(1, soundingBreadContent());
    shop.sim.world.add(shop.cook, ActionPace, { work: 200 });
    const batchTicksAtCue: number[] = [];
    let baked = -1;
    for (let i = 0; i < BAKE_CLIP_TICKS && baked < 0; i++) {
      shop.sim.events.clear();
      tick(shop);
      const cycle = shop.sim.world.tryGet(shop.shop, Production)?.cycles[0];
      if (cycle !== undefined) expect(cycle).toMatchObject({ duration: 6, clipTicks: BAKE_CLIP_TICKS });
      for (const ev of shop.sim.events.current()) {
        if (ev.kind === 'atomicSound') batchTicksAtCue.push(batchTicks(shop.sim, shop.shop) ?? -1);
        if (ev.kind === 'goodProduced') baked = i;
      }
    }
    // The shovel's clip tick 5 is reached on the batch's third tick at twice the pace.
    expect(batchTicksAtCue).toEqual([3]);
    // One tick to step inside, then the six the batch runs.
    expect(baked).toBe(6);
  });

  it('drops the clip the moment the operator is no longer working the seat', () => {
    const shop = staffedKitchen(2);
    for (let i = 0; i < 3; i++) tick(shop);
    expect(shop.sim.world.has(shop.cook, CurrentAtomic)).toBe(true);
    // Unemployed mid-batch: the producer drive stops re-deriving the clip, so the re-plan that releases
    // the indoor hold must take the clip with it rather than leave it free-running against a batch it
    // no longer tracks.
    shop.sim.world.remove(shop.cook, JobAssignment);
    plannerSystem(shop.sim.world, ctxOf(shop.sim));
    expect(shop.sim.world.has(shop.cook, CurrentAtomic)).toBe(false);
  });

  it('shows each seat its own batch, and gives a hand beyond them nothing to perform', () => {
    const sim = new Simulation({ seed: 1, content: craftablePlankContent(), map: grassMap(4, 1) });
    const mill = buildingAt(sim, TWIN_MILL, 1, 0, [[WOOD, 2]]);
    const shop = { sim, shop: mill, cook: settlerAt(sim, 1, 0, CARPENTER, mill) };
    const world = shop.sim.world;
    const second = settlerAt(shop.sim, 1, 0, CARPENTER, shop.shop);
    const third = settlerAt(shop.sim, 1, 0, CARPENTER, shop.shop);
    world.add(shop.shop, Production, {
      cycles: [
        { elapsed: 3, duration: KITCHEN_RECIPE_TICKS, goodType: PLANK, operator: null },
        { elapsed: 11, duration: KITCHEN_RECIPE_TICKS, goodType: PLANK, operator: null },
      ],
    });
    const seatOf = (worker: Entity): number | null => {
      removeCurrentAtomic(world, worker);
      startCraftAtomic(world, ctxOf(shop.sim), worker, shop.shop);
      return world.has(worker, AtomicClock)
        ? atomicElapsed(world.get(worker, AtomicClock), fixtureTick(shop.sim))
        : null;
    };
    expect(seatOf(shop.cook)).toBe(3);
    expect(seatOf(second)).toBe(11);
    // More hands than batches: the spare performs nothing rather than doubling a co-worker's motion.
    expect(seatOf(third)).toBeNull();
  });

  it('gives the operator standing inside a batch that is actually advancing', () => {
    // Production advances one batch per operator present, so a seat handed out in claim order can point
    // at a batch whose clock never moves while its co-worker is still walking to the door.
    const sim = new Simulation({ seed: 1, content: craftablePlankContent(), map: grassMap(8, 1) });
    const mill = buildingAt(sim, TWIN_MILL, 1, 0, [[WOOD, 4]]);
    const walker = settlerAt(sim, 7, 0, CARPENTER, mill); // lower id: claims first, arrives last
    const inside = settlerAt(sim, 1, 0, CARPENTER, mill);
    const world = sim.world;
    world.add(mill, Production, {
      cycles: [
        { elapsed: 3, duration: TWIN_MILL_RECIPE_TICKS, goodType: PLANK, operator: null },
        { elapsed: 11, duration: TWIN_MILL_RECIPE_TICKS, goodType: PLANK, operator: null },
      ],
    });

    plannerSystem(world, ctxOf(sim));

    expect(world.has(walker, Resting)).toBe(false);
    expect(world.has(walker, CurrentAtomic)).toBe(false);
    expect(atomicElapsed(world.get(inside, AtomicClock), fixtureTick(sim))).toBe(3);
  });

  it('lets a player order take the operator over at once instead of parking behind the clip', () => {
    // The craft clip is not a committed swing, so `deferOrderDuringAtomic` must not hold the order for
    // the length of a batch the way it holds one behind a harvest stroke.
    const shop = staffedKitchen(2);
    const world = shop.sim.world;
    world.add(shop.cook, Owner, { player: 0 });
    for (let i = 0; i < 3; i++) tick(shop);
    expect(world.has(shop.cook, CurrentAtomic)).toBe(true);

    shop.sim.enqueue(playerCommand(0, { kind: 'moveUnit', entity: shop.cook, x: 3, y: 0 }));
    shop.sim.step();

    expect(world.has(shop.cook, DeferredOrder)).toBe(false);
    expect(world.has(shop.cook, PlayerOrder)).toBe(true);
  });
});

describe('a seated crafter between its idle beats', () => {
  /** Step `shop` until its cook sits at a running batch's clip, standing through its idle beats. */
  function seat(shop: Shop): void {
    const { world } = shop.sim;
    for (let i = 0; i < IDLE_REPLAN_PERIOD_TICKS; i++) {
      if (world.has(shop.cook, CurrentAtomic) && world.has(shop.cook, IdleStand)) return;
      shop.sim.step();
    }
    throw new Error('the cook never sat down');
  }

  it('keeps its clip instead of re-deriving it every tick, in step with the batch', () => {
    const shop = staffedKitchen(3);
    const { world } = shop.sim;
    seat(shop);
    // Within one batch: its end and the next batch's start rewrite the clip by design.
    const batchLeft = (): number => KITCHEN_RECIPE_TICKS - (batchTicks(shop.sim, shop.shop) ?? 0);
    let clipWrites = 0;
    for (let i = 0; i < IDLE_REPLAN_PERIOD_TICKS && batchLeft() > 1; i++) {
      const before = world.componentGeneration(CurrentAtomic);
      shop.sim.step();
      if (world.componentGeneration(CurrentAtomic) !== before) clipWrites++;
    }
    expect(clipWrites).toBeLessThanOrEqual(1); // the workshop's own beat
    expect(atomicElapsed(world.get(shop.cook, AtomicClock), fixtureTick(shop.sim))).toBe(
      batchTicks(shop.sim, shop.shop),
    );
  });

  it('leaves its seat for a meal within one idle period once hunger crosses the drive threshold', () => {
    const sim = new Simulation({ seed: 1, content: testContent(), map: grassMap(4, 1) });
    const kitchen = buildingAt(sim, KITCHEN, 1, 0, [
      [WOOD, 3],
      [BREAD, 2],
    ]);
    const shop = { sim, shop: kitchen, cook: settlerAt(sim, 1, 0, CARPENTER, kitchen) };
    seat(shop);

    setNeeds(sim, shop.cook, { hunger: justAbove(NEED_DRIVE_THRESHOLD) });
    const eating = (): boolean => sim.world.tryGet(shop.cook, CurrentAtomic)?.effect.kind === 'eat';
    for (let i = 0; i < IDLE_REPLAN_PERIOD_TICKS && !eating(); i++) sim.step();

    expect(eating()).toBe(true);
  });

  /** A two-seat mill running `elapsed` batches, and a ctx whose tick and the next are off its crew's idle
   *  beat. */
  function twinMill(...elapsed: number[]) {
    const sim = new Simulation({ seed: 1, content: craftablePlankContent(), map: grassMap(8, 1) });
    const mill = buildingAt(sim, TWIN_MILL, 1, 0, [[WOOD, 4]]);
    if (elapsed.length > 0) {
      sim.world.add(mill, Production, {
        cycles: elapsed.map((e) => ({
          elapsed: e,
          duration: TWIN_MILL_RECIPE_TICKS,
          goodType: PLANK,
          operator: null,
        })),
      });
    }
    const ctx = ctxOf(sim);
    const due = (tick: number): boolean => idleReplanDue(tick, mill, IDLE_REPLAN_PERIOD_TICKS);
    let tick = ctx.tick;
    while (due(tick) || due(tick + 1)) tick++;
    return { sim, mill, offBeat: { ...ctx, tick } };
  }

  /** Sit `e` at its assigned batch, standing through its idle beats. */
  function sitAt(sim: Simulation, ctx: SystemContext, e: Entity, mill: Entity): void {
    sim.world.add(e, Resting, { at: mill });
    startCraftAtomic(sim.world, ctx, e, mill);
    sim.world.add(e, IdleStand, { standing: false });
  }

  it('re-pairs the crew the tick a batch finishes, without waiting for the beat', () => {
    const { sim, mill, offBeat } = twinMill(TWIN_MILL_RECIPE_TICKS - 1, 5);
    const first = settlerAt(sim, 1, 0, CARPENTER, mill);
    const second = settlerAt(sim, 1, 0, CARPENTER, mill);
    sitAt(sim, offBeat, first, mill);
    sitAt(sim, offBeat, second, mill);

    productionSystem(sim.world, offBeat); // batch 0 lands; the one left advances to 6
    plannerSystem(sim.world, { ...offBeat, tick: offBeat.tick + 1 }); // the planner's next pass

    expect(atomicElapsed(sim.world.get(second, AtomicClock), fixtureTick(sim))).toBe(6);
    expect(sim.world.has(first, CurrentAtomic)).toBe(false); // its batch landed; the other is second's
  });

  it('re-pairs the whole crew when one crafter is woken alone', () => {
    const { sim, mill, offBeat } = twinMill(3, 11);
    const first = settlerAt(sim, 1, 0, CARPENTER, mill);
    const second = settlerAt(sim, 1, 0, CARPENTER, mill);
    sitAt(sim, offBeat, first, mill);
    sitAt(sim, offBeat, second, mill);

    wakeIdle(sim.world, first); // an order or errand addressed to it alone
    plannerSystem(sim.world, offBeat);

    expect(atomicElapsed(sim.world.get(first, AtomicClock), fixtureTick(sim))).toBe(3);
    expect(atomicElapsed(sim.world.get(second, AtomicClock), fixtureTick(sim))).toBe(11);
  });

  it('re-pairs displayed batches in canonical operator order when a lower-id hand arrives', () => {
    const sim = new Simulation({ seed: 1, content: craftablePlankContent(), map: grassMap(8, 1) });
    const mill = buildingAt(sim, TWIN_MILL, 1, 0, [[WOOD, 4]]);
    const arriving = settlerAt(sim, 1, 0, CARPENTER, mill); // lower id: plans first in the pass
    const seated = settlerAt(sim, 1, 0, CARPENTER, mill);
    const world = sim.world;
    world.add(mill, Production, {
      cycles: [
        { elapsed: 3, duration: TWIN_MILL_RECIPE_TICKS, goodType: PLANK, operator: null },
        { elapsed: 11, duration: TWIN_MILL_RECIPE_TICKS, goodType: PLANK, operator: null },
      ],
    });
    const ctx = ctxOf(sim);
    const offBeat = {
      ...ctx,
      tick: idleReplanDue(ctx.tick, mill, IDLE_REPLAN_PERIOD_TICKS) ? ctx.tick + 1 : ctx.tick,
    };
    world.add(seated, Resting, { at: mill });
    startCraftAtomic(world, offBeat, seated, mill);
    world.add(seated, IdleStand, { standing: false });

    plannerSystem(world, offBeat);

    expect(atomicElapsed(world.get(seated, AtomicClock), fixtureTick(sim))).toBe(11);
    expect(atomicElapsed(world.get(arriving, AtomicClock), fixtureTick(sim))).toBe(3);
  });
});
