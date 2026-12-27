import { type ContentSet, parseContentSet } from '@open-northland/data';
import { describe, expect, it } from 'vitest';
import {
  aiControlEntity,
  Marriage,
  Position,
  Resource,
  Settler,
  SettlerProgress,
  StalledPlacements,
  WorkFlag,
} from '../../../../src/components/index.js';
import type { Command } from '../../../../src/core/commands/index.js';
import type { Entity } from '../../../../src/ecs/world.js';
import { nodeOfPosition, Simulation } from '../../../../src/index.js';
import type { NodeId } from '../../../../src/nav/terrain/index.js';
import { COMPUTER_DECISION_INTERVAL_TICKS } from '../../../../src/systems/ai-shared/cadence.js';
import { anchorNodeOf } from '../../../../src/systems/ai-shared/node-geometry.js';
import {
  FLAG_FOLLOW_CHECK_PERIOD_TICKS,
  FOLLOW_FLAG_BAND,
  flagFollowSystem,
  REPLANT_RETRY_EVERY_CHECKS,
} from '../../../../src/systems/assistant/flag-follow.js';
import { BUILDING_GOODS_GROW_FROM_TICKS } from '../../../../src/systems/computer-player/game-phase.js';
import {
  BUILDER_CAP,
  BUILDERS_PER_OPEN_SITE,
  CIVILIANS_PER_CLEARING_COLLECTOR,
  COLLECTOR_TARGET_BY_GOOD_ID,
  CORE_BUILDERS,
  FLAG_MAX_DISTANCE_NODES,
  FLAG_MIN_DISTANCE_NODES,
  STALLED_BUILDER_CAP,
  workforceModule,
} from '../../../../src/systems/computer-player/index.js';
import {
  gathererReach,
  nearestLiveResource,
  workableResourceTest,
} from '../../../../src/systems/computer-player/live-resources.js';
import {
  GENERIC_COLLECTOR_TARGET,
  SHORTAGE_BUILDER_FLOOR,
} from '../../../../src/systems/computer-player/workforce/collectors/index.js';
import {
  flagGround,
  flagSpotNear,
  unsealedResourceTest,
} from '../../../../src/systems/computer-player/workforce/flag-spots.js';
import { resourceStanceCells } from '../../../../src/systems/footprint/interaction.js';
import { workFlagPlacementTest } from '../../../../src/systems/index.js';
import { setAssistantMoveFlags } from '../../../../src/systems/orders/assistant.js';
import { networkLimitAt } from '../../../../src/systems/signposts/index.js';
import { aiContent } from '../../../fixtures/ai-content.js';
import { placing } from '../../../fixtures/buildings.js';
import { withLooks } from '../../../fixtures/content/looks.js';
import { gatherPick } from '../../../fixtures/production-counters.js';
import { grassNodeMap, waterColumnMap } from '../../../fixtures/terrain.js';
import {
  aiSim,
  BAKER,
  BAKERY_TYPE,
  BUILDER,
  CIVILIST,
  COLLECTOR,
  collectModule,
  ctxOf,
  entityOfBuilding,
  FARM_TYPE,
  FARMER,
  HOME_TYPE,
  HQ_TYPE,
  IRON,
  IRON_GATE_XP,
  MUD,
  makeAiSeat,
  oneLine,
  placeHq,
  placeResources,
  RESOURCE_SPOTS,
  SCOUT,
  SEAT,
  STONE,
  STONE_XP_TRACK,
  seatEconomy,
  spawnMen,
  VEHICLE_YARD_TYPE,
  VIKING,
  WOOD,
  WOOD_HARVEST,
  wallOver,
} from '../support.js';

const FIRST_WORKSHOP_SPOT = { x: 40, y: 16 };
const SECOND_WORKSHOP_SPOT = { x: 40, y: 26 };
const THIRD_WORKSHOP_SPOT = { x: 50, y: 26 };

/** The fixture's eaten food good (`food_simple`). */
const FOOD = 3;

/** The AI fixture whose bakery bakes the eaten food out of wood, so it makes food. */
function bakingContent(): ContentSet {
  const base = aiContent();
  return parseContentSet(
    withLooks({
      ...base,
      buildings: base.buildings.map((b) =>
        b.typeId === BAKERY_TYPE
          ? {
              ...b,
              recipes: [
                {
                  inputs: [{ goodType: WOOD, amount: 1 }],
                  outputs: [{ goodType: FOOD, amount: 1 }],
                  ticks: 180,
                },
              ],
            }
          : b,
      ),
    }),
  );
}

/** The cell column of {@link waterSim}'s strip: its node columns lie between the HQ (hx 30) and
 *  {@link FAR_BANK}. */
const WATER_CELL_COLUMN = 22;

/** Three deposit spots on the far bank of {@link waterSim}'s strip. */
const FAR_BANK = [
  { x: 54, y: 16 },
  { x: 56, y: 8 },
  { x: 56, y: 24 },
] as const;

/** {@link aiSim}'s map split by a full-height water strip no walk crosses. */
function waterSim(): Simulation {
  const sim = new Simulation({
    seed: 1,
    content: aiContent(),
    map: waterColumnMap(32, 16, WATER_CELL_COLUMN),
  });
  sim.enqueueSetup({ kind: 'setPlayerPlacementTribes', player: SEAT, tribes: [VIKING] });
  return sim;
}

const posted = (commands: readonly Command[]) =>
  commands.flatMap((c) => (c.kind === 'setGatherGood' ? [c.goodType] : []));

const holdersOf = (sim: Simulation, good: number) =>
  [...sim.world.query(Settler, WorkFlag)].filter((e) => gatherPick(sim, e) === good);

/** The allocator's hiring ladder: collector posts, workshop staffing tiers, scout, builder reserve. */

/** Run the assistant's flag follow once on a beat that is both `holder`'s check and his retry phase, with
 *  the seat's switch on, and return where his flag stands after it. */
function followFlag(sim: Simulation, holder: Entity): { hx: number; hy: number } {
  if (!sim.assistantMovesFlags(SEAT))
    setAssistantMoveFlags(sim.world, { kind: 'setAssistantMoveFlags', player: SEAT, enabled: true });
  let round = 1;
  while ((round + holder) % REPLANT_RETRY_EVERY_CHECKS !== 0) round++;
  flagFollowSystem(sim.world, ctxOf(sim, followCheckTick(sim, holder, round)));
  return flagNodeOf(sim, holder);
}

/** The tick of `holder`'s flag-follow check in `round`: his slice of the ascending flag gatherers. */
function followCheckTick(sim: Simulation, holder: Entity, round: number): number {
  const slice = sim.world.canonicalQuery(WorkFlag).indexOf(holder) % FLAG_FOLLOW_CHECK_PERIOD_TICKS;
  return round * FLAG_FOLLOW_CHECK_PERIOD_TICKS + slice;
}

function flagNodeOf(sim: Simulation, holder: Entity): { hx: number; hy: number } {
  const at = sim.world.get(sim.world.get(holder, WorkFlag).flag, Position);
  return nodeOfPosition(at.x, at.y);
}

describe('workforce module (collectResources)', () => {
  it('hires flag collectors beside their resources, one scout, and the builder reserve', () => {
    const sim = aiSim();
    placeHq(sim);
    placeResources(sim);
    spawnMen(sim, 6);
    sim.step();

    const commands = [...collectModule.run(sim.world, ctxOf(sim), SEAT)];
    const jobs = commands.filter((c) => c.kind === 'setJob');
    const flags = commands.filter((c) => c.kind === 'setWorkFlag');
    const selections = commands.filter((c) => c.kind === 'setGatherGood');
    const staffing = commands.filter((c) => c.kind === 'assignWorker');
    // Three collectors in the plan's clay → stone → wood order, then the scout; the two men left over
    // join the builder reserve. The HQ gets no carrier: a storage post is a target-tier extra, and a
    // six-man crew never fills the reserve, let alone clears it.
    expect(jobs.map((j) => j.jobType)).toEqual([COLLECTOR, COLLECTOR, COLLECTOR, SCOUT, BUILDER, BUILDER]);
    expect(selections.map((s) => s.goodType)).toEqual([MUD, STONE, WOOD]);
    expect(staffing).toEqual([]);
    // Each good's first flag stands as close to its resource as a legal node allows - never on top of it.
    const spots = [RESOURCE_SPOTS.mud, RESOURCE_SPOTS.stone, RESOURCE_SPOTS.wood];
    expect(flags).toHaveLength(3);
    for (const [i, f] of flags.entries()) {
      const spot = spots[i];
      if (spot === undefined) throw new Error('unreachable: three spots for three flags');
      const dist = Math.abs(f.x - spot.x) + Math.abs(f.y - spot.y);
      expect(dist).toBeGreaterThan(0);
      expect(dist).toBeLessThan(FLAG_MIN_DISTANCE_NODES);
    }
    // Distinct settlers throughout - the allocator never claims one person twice.
    const claimed = jobs.map((c) => c.entity);
    expect(new Set(claimed).size).toBe(claimed.length);

    // Applying the decision settles the seat: the next decision has nothing left to do.
    for (const c of commands) sim.enqueueSetup(c);
    sim.step();
    expect([...collectModule.run(sim.world, ctxOf(sim), SEAT)]).toEqual([]);
    const bound = [...sim.world.query(Settler, WorkFlag)];
    expect(bound).toHaveLength(3);
    expect(bound.map((e) => gatherPick(sim, e)).sort((a, b) => (a ?? 0) - (b ?? 0))).toEqual(
      [WOOD, MUD, STONE].sort((a, b) => a - b),
    );
  });

  it("keeps the open sites' builders ahead of the shortage posts and sends the extra posts back to them", () => {
    const sim = aiSim();
    placeHq(sim);
    placeResources(sim, [RESOURCE_SPOTS.mud, RESOURCE_SPOTS.stone, RESOURCE_SPOTS.wood]);
    const site = (spot: { x: number; y: number }, buildingType = HOME_TYPE) =>
      sim.enqueueSetup({
        kind: 'placeBuilding',
        ...placing(sim.content, buildingType, VIKING),
        ...spot,
        owner: SEAT,
        underConstruction: true,
      });
    const sitesFloor = 3 * BUILDERS_PER_OPEN_SITE;
    expect(sitesFloor).toBeGreaterThan(SHORTAGE_BUILDER_FLOOR);
    for (const spot of [FIRST_WORKSHOP_SPOT, SECOND_WORKSHOP_SPOT, THIRD_WORKSHOP_SPOT]) site(spot);
    // Four men for the row posts and the scout, and one builder past the three sites' floor. The store is
    // empty from the growth clock, so stone and wood each want a shortage post ahead of the reserve.
    spawnMen(sim, 4);
    spawnMen(sim, sitesFloor + 1, BUILDER);
    sim.step();
    const tick = BUILDING_GOODS_GROW_FROM_TICKS;
    const decide = () => {
      const commands = [...collectModule.run(sim.world, ctxOf(sim, tick), SEAT)];
      for (const c of commands) sim.enqueueSetup(c);
      sim.step();
      return commands;
    };
    const builders = () =>
      [...sim.world.query(Settler)].filter((e) => sim.world.get(e, Settler).jobType === BUILDER);

    expect(posted(decide())).toEqual([MUD, STONE, WOOD]);
    expect(builders()).toHaveLength(sitesFloor + 1);
    // Only the builder past the floor takes a shortage post.
    expect(posted(decide())).toEqual([STONE]);
    expect(builders()).toHaveLength(sitesFloor);
    expect(posted(decide())).toEqual([]);

    // A workshop's vehicle site raises no floor: builders never serve it.
    site({ x: 50, y: 16 }, VEHICLE_YARD_TYPE);
    sim.step();
    expect(decide().filter((c) => c.kind === 'setJob' && c.jobType === BUILDER)).toEqual([]);
    expect(builders()).toHaveLength(sitesFloor);

    // A fourth site raises the floor past the builders: the stone post beyond the row goes back to them.
    site({ x: 56, y: 16 });
    sim.step();
    const back = decide().filter((c) => c.kind === 'setJob' && c.jobType === BUILDER);
    expect(back).toHaveLength(1);
    expect(builders()).toHaveLength(sitesFloor + 1);
    expect(holdersOf(sim, STONE)).toHaveLength(COLLECTOR_TARGET_BY_GOOD_ID.stone ?? 0);
  });

  it('sends extra generic gatherers to clear ground while a placement is stalled, ahead of the carriers', () => {
    const sim = aiSim();
    placeHq(sim);
    placeResources(sim, [RESOURCE_SPOTS.mud, RESOURCE_SPOTS.stone, RESOURCE_SPOTS.wood]);
    spawnMen(sim, BUILDER_CAP + 7);
    makeAiSeat(sim, SEAT);
    sim.step();
    seatEconomy(sim, 'rich'); // a seat with room: no digging posts ride on the ladder
    const carrier = aiControlEntity(sim.world, SEAT);
    if (carrier === null) throw new Error('setup: no AI carrier');
    sim.world.add(carrier, StalledPlacements, {
      retryTicks: new Map([['opening:0', Number.MAX_SAFE_INTEGER]]),
      holding: new Map([['opening', 'opening:0']]),
    });

    const commands = [...collectModule.run(sim.world, ctxOf(sim), SEAT)];
    // The same men as the unstalled ladder above call for three clearing posts, and the reserve shrinks to
    // its stalled floor: after 3 first posts, the scout and that floor, the generic and clearing posts
    // come ahead of the carriers.
    const clearing = Math.floor((BUILDER_CAP + 7) / CIVILIANS_PER_CLEARING_COLLECTOR);
    const selections = commands.filter((c) => c.kind === 'setGatherGood');
    expect(selections.map((s) => s.goodType)).toEqual([
      MUD,
      STONE,
      WOOD,
      ...Array(GENERIC_COLLECTOR_TARGET + clearing).fill(null),
    ]);
    expect(commands.filter((c) => c.kind === 'setJob' && c.jobType === BUILDER)).toHaveLength(
      STALLED_BUILDER_CAP,
    );
    const hq = entityOfBuilding(sim, HQ_TYPE);
    expect(commands.filter((c) => c.kind === 'assignWorker' && c.building === hq)).toEqual([]);

    // Every clearing post is recognized while the stall lasts - nothing is re-hired.
    for (const c of commands) sim.enqueueSetup(c);
    sim.step();
    expect(
      [...collectModule.run(sim.world, ctxOf(sim), SEAT)].filter((c) => c.kind === 'setGatherGood'),
    ).toEqual([]);
  });

  it('moves a generic collector whose circle holds nothing its trade can harvest, or retires it', () => {
    const sim = aiSim();
    placeHq(sim);
    sim.enqueueSetup({ kind: 'spawnSettler', jobType: COLLECTOR, x: 10, y: 10, tribe: VIKING, owner: SEAT });
    sim.step();
    const gatherer = [...sim.world.query(Settler)].find(
      (e) => sim.world.get(e, Settler).jobType === COLLECTOR,
    );
    if (gatherer === undefined) throw new Error('setup: gatherer missing');
    sim.enqueueSetup({ kind: 'setWorkFlag', entity: gatherer, x: 12, y: 12 });
    sim.enqueueSetup({ kind: 'setGatherGood', entity: gatherer, goodType: null });
    sim.step();

    // Nothing to follow: the flag follow misses once, and the decision after it retires him.
    followFlag(sim, gatherer);
    const commands = [...collectModule.run(sim.world, ctxOf(sim), SEAT)];
    expect(commands.filter((c) => c.kind === 'setJob' && c.entity === gatherer)).toEqual([
      { kind: 'setJob', entity: gatherer, jobType: BUILDER },
    ]);

    // With a collected good standing past the circle, he keeps his post and the flag follow moves the
    // flag there.
    const FAR = { x: 56, y: 28 };
    placeResources(sim, [{ ...RESOURCE_SPOTS.wood, ...FAR }]);
    sim.step();
    const own = [...collectModule.run(sim.world, ctxOf(sim), SEAT)].filter(
      (c) => (c.kind === 'setJob' || c.kind === 'setWorkFlag') && c.entity === gatherer,
    );
    expect(own).toEqual([]);
    const flag = followFlag(sim, gatherer);
    expect(Math.abs(flag.hx - FAR.x) + Math.abs(flag.hy - FAR.y)).toBeLessThanOrEqual(FOLLOW_FLAG_BAND.max);
  });

  it('claims at most the builder reserve; leftover men keep their trade', () => {
    const sim = aiSim();
    placeHq(sim);
    // No resources: no collectors wanted, and a small seat's HQ takes no carrier - the ladder is scout +
    // the reserve.
    spawnMen(sim, BUILDER_CAP + 6);
    sim.step();

    const commands = [...collectModule.run(sim.world, ctxOf(sim), SEAT)];
    const builders = commands.filter((c) => c.kind === 'setJob').filter((c) => c.jobType === BUILDER);
    expect(builders).toHaveLength(BUILDER_CAP);
    // The scout and the reserve are claimed; the five leftovers get NO order - the cap never
    // over-converts.
    const ordered = new Set(
      commands.flatMap((c) => (c.kind === 'setJob' || c.kind === 'assignWorker' ? [c.entity] : [])),
    );
    expect(ordered.size).toBe(BUILDER_CAP + 1);
  });

  it('moves a collector flag when its patch runs dry, and retires the collector when the map is', () => {
    const sim = aiSim();
    placeHq(sim);
    placeResources(sim, [RESOURCE_SPOTS.wood]);
    spawnMen(sim, 1);
    sim.step();
    for (const c of collectModule.run(sim.world, ctxOf(sim), SEAT)) sim.enqueueSetup(c);
    sim.step();

    // Drain the standing node and offer a fresh one across the map - outside the flag's circle.
    const FAR = { x: 8, y: 24 };
    for (const e of sim.world.query(Resource)) sim.world.mut(e, Resource).remaining = 0;
    sim.enqueueSetup({
      kind: 'placeResource',
      good: WOOD,
      x: FAR.x,
      y: FAR.y,
      remaining: 5,
      harvestAtomic: WOOD_HARVEST,
    });
    sim.step();
    const collector = [...sim.world.query(Settler, WorkFlag)][0];
    if (collector === undefined) throw new Error('setup: the collector');
    const flag = followFlag(sim, collector);
    const dist = Math.abs(flag.hx - FAR.x) + Math.abs(flag.hy - FAR.y);
    expect(dist).toBeGreaterThanOrEqual(FOLLOW_FLAG_BAND.min);
    expect(dist).toBeLessThanOrEqual(FOLLOW_FLAG_BAND.max);

    // With every wood node gone the follow misses, and the collector rejoins the builder pool.
    for (const e of sim.world.query(Resource)) sim.world.mut(e, Resource).remaining = 0;
    followFlag(sim, collector);
    const retire = [...collectModule.run(sim.world, ctxOf(sim), SEAT)];
    expect(retire).toEqual([{ kind: 'setJob', entity: collector, jobType: BUILDER }]);
  });

  it('staffs the farm with one farmer at the minimum, never the carrier slot', () => {
    const sim = aiSim();
    placeHq(sim);
    sim.enqueueSetup({
      kind: 'placeBuilding',
      ...placing(sim.content, FARM_TYPE, VIKING),
      x: 40,
      y: 16,
      owner: SEAT,
    });
    // No resources on this map: no collectors are wanted, staffing draws straight from the builders.
    spawnMen(sim, 6, BUILDER);
    sim.step();

    const commands = [...collectModule.run(sim.world, ctxOf(sim), SEAT)];
    const farm = entityOfBuilding(sim, FARM_TYPE);
    const staffing = commands.filter((c) => c.kind === 'assignWorker').filter((c) => c.building === farm);
    // One farmer despite 4 farmer slots; the second and third wait for the target tier behind the
    // builder reserve, and the farm's carrier slot is never filled.
    expect(staffing.map((c) => c.jobPriority)).toEqual([[FARMER]]);
  });

  it('hires the iron collector only once the build order reaches its gated entry', () => {
    const sim = aiSim();
    placeHq(sim);
    placeResources(sim, [RESOURCE_SPOTS.iron]);
    spawnMen(sim, 4);
    sim.step();
    // One man has dug stone before - iron's `needforgood` XP gate demands an experienced digger.
    const veteran = [...sim.world.query(Settler)].find((e) => sim.world.get(e, Settler).jobType === CIVILIST);
    if (veteran === undefined) throw new Error('setup: no spawned man');
    sim.world.mut(veteran, SettlerProgress).experience.set(STONE_XP_TRACK, IRON_GATE_XP);

    // The gate: iron is listed after the farm entry, so an unmet farm keeps it unwanted.
    const gated = workforceModule(
      oneLine([
        { kind: 'place', building: 'work_farm_00', count: 1 },
        { kind: 'collector', good: 'iron' },
      ]),
    );
    const before = [...gated.run(sim.world, ctxOf(sim), SEAT)];
    expect(before.filter((c) => c.kind === 'setGatherGood')).toEqual([]);

    // A standing farm (any construction state counts) satisfies the entry - iron is now wanted,
    // and the hire lands on the one man whose XP clears the threshold.
    sim.enqueueSetup({
      kind: 'placeBuilding',
      ...placing(sim.content, FARM_TYPE, VIKING),
      x: 36,
      y: 16,
      owner: SEAT,
    });
    sim.step();
    const after = [...gated.run(sim.world, ctxOf(sim), SEAT)];
    expect(after.filter((c) => c.kind === 'setGatherGood')).toEqual([
      { kind: 'setGatherGood', entity: veteran, goodType: IRON },
    ]);
  });

  it('gates the iron post on accrued XP: fresh spares wait, a veteran digger is re-posted', () => {
    const sim = aiSim();
    placeHq(sim);
    // Three men: the stone hire, the scout the allocator also calls up, and the spare who later
    // backfills the vacated stone post.
    placeResources(sim, [RESOURCE_SPOTS.stone, RESOURCE_SPOTS.iron]);
    spawnMen(sim, 3);
    sim.step();
    const gated = workforceModule(oneLine([{ kind: 'collector', good: 'iron' }]));

    // Fresh men: stone hires (ungated); iron finds no qualified spare and no veteran - it waits.
    const fresh = [...gated.run(sim.world, ctxOf(sim), SEAT)];
    expect(fresh.filter((c) => c.kind === 'setGatherGood').map((c) => c.goodType)).toEqual([STONE]);
    for (const c of fresh) sim.enqueueSetup(c);
    sim.step();

    // The stone collector has dug (its stone-track XP stands): the next decision re-posts IT onto
    // iron - the fresh spare still may not mine iron.
    const collector = [...sim.world.query(Settler, WorkFlag)][0];
    if (collector === undefined) throw new Error('setup: stone collector missing');
    sim.world.mut(collector, SettlerProgress).experience.set(STONE_XP_TRACK, IRON_GATE_XP);
    const swap = [...gated.run(sim.world, ctxOf(sim), SEAT)];
    expect(swap.filter((c) => c.kind === 'setGatherGood')).toEqual([
      { kind: 'setGatherGood', entity: collector, goodType: IRON },
    ]);
    const flag = swap.find((c) => c.kind === 'setWorkFlag');
    if (flag === undefined) throw new Error('expected the veteran flag beside the iron deposit');
    const toIron = Math.abs(flag.x - RESOURCE_SPOTS.iron.x) + Math.abs(flag.y - RESOURCE_SPOTS.iron.y);
    expect(toIron).toBeGreaterThanOrEqual(FLAG_MIN_DISTANCE_NODES);
    expect(toIron).toBeLessThanOrEqual(FLAG_MAX_DISTANCE_NODES);
    for (const c of swap) sim.enqueueSetup(c);
    sim.step();

    // The vacated stone post is rehired once a spare man exists again - self-healing. (The first
    // decision's ladder claimed every original man: collector and scout.)
    sim.enqueueSetup({ kind: 'spawnSettler', jobType: CIVILIST, x: 6, y: 6, tribe: VIKING, owner: SEAT });
    sim.step();
    const rehire = [...gated.run(sim.world, ctxOf(sim), SEAT)];
    expect(rehire.filter((c) => c.kind === 'setGatherGood').map((c) => c.goodType)).toEqual([STONE]);
  });

  it('moves a flag off a deposit a building has buried, though the deposit is not dug out', () => {
    const sim = aiSim();
    placeHq(sim);
    placeResources(sim, [RESOURCE_SPOTS.mud]);
    spawnMen(sim, 1);
    sim.step();
    for (const c of collectModule.run(sim.world, ctxOf(sim), SEAT)) sim.enqueueSetup(c);
    sim.step();

    // Walls over every cell a digger could stand on leave the deposit standing but out of reach; a fresh
    // one waits across the map.
    const terrain = sim.terrain;
    const buried = [...sim.world.query(Resource)].find((e) => sim.world.get(e, Resource).goodType === MUD);
    if (buried === undefined || terrain === undefined) throw new Error('setup: the deposit');
    const { x, y } = RESOURCE_SPOTS.mud;
    const anchor = terrain.nodeAt(x, y);
    const stance = [
      anchor,
      ...terrain.walkableNeighbours(anchor),
      ...resourceStanceCells(sim.world, ctxOf(sim), terrain, buried),
    ];
    wallOver(
      sim,
      stance.map((cell) => ({ x: terrain.xOf(cell), y: terrain.yOf(cell) })),
    );
    const FRESH = { x: 50, y: 8 };
    placeResources(sim, [{ ...RESOURCE_SPOTS.mud, ...FRESH }]);
    sim.step();
    expect(workableResourceTest(sim.world, ctxOf(sim), terrain)(buried)).toBe(false);

    // A patch with nothing workable left is a worked-out one.
    const [holder] = holdersOf(sim, MUD);
    if (holder === undefined) throw new Error('setup: the clay holder');
    const flag = followFlag(sim, holder);
    expect(Math.abs(flag.hx - FRESH.x) + Math.abs(flag.hy - FRESH.y)).toBeLessThanOrEqual(
      FOLLOW_FLAG_BAND.max,
    );
  });

  it('moves a flag a blocker ring seals in a pocket with its deposit, the holder left outside', () => {
    const sim = aiSim();
    placeHq(sim);
    placeResources(sim, [RESOURCE_SPOTS.mud]);
    spawnMen(sim, 1);
    sim.step();
    for (const c of collectModule.run(sim.world, ctxOf(sim), SEAT)) sim.enqueueSetup(c);
    sim.step();
    const terrain = sim.terrain;
    const deposit = [...sim.world.query(Resource)].find((e) => sim.world.get(e, Resource).goodType === MUD);
    const [holder] = holdersOf(sim, MUD);
    if (terrain === undefined || deposit === undefined || holder === undefined) throw new Error('setup');
    const at = sim.world.get(deposit, Position);
    const depositNode = nodeOfPosition(at.x, at.y);
    const flagAt = sim.world.get(sim.world.get(holder, WorkFlag).flag, Position);
    const flagNode = nodeOfPosition(flagAt.x, flagAt.y);
    const flagCell = terrain.nodeAt(flagNode.hx, flagNode.hy);

    // A ring of blockers one pathfinder step past the flag seals the deposit, its stance cells and the
    // flag in one pocket. Every resource inside the flag's circle reads workable from the flag itself.
    const FLOOD_DEPTH = 10; // steps, past the flag's 4..6-node band
    const depth = new Map<NodeId, number>([[terrain.nodeAt(depositNode.hx, depositNode.hy), 0]]);
    const queue: NodeId[] = [...depth.keys()];
    for (let i = 0; i < queue.length; i++) {
      const node = queue[i];
      const d = node === undefined ? undefined : depth.get(node);
      if (node === undefined || d === undefined || d >= FLOOD_DEPTH) continue;
      for (const { node: next } of terrain.steps(node)) {
        if (depth.has(next)) continue;
        depth.set(next, d + 1);
        queue.push(next);
      }
    }
    const flagDepth = depth.get(flagCell);
    if (flagDepth === undefined || flagDepth >= FLOOD_DEPTH)
      throw new Error('setup: the flag lies off the flood');
    const inside = (node: NodeId): boolean => (depth.get(node) ?? FLOOD_DEPTH) <= flagDepth;
    const ring = [...depth]
      .filter(([, d]) => d === flagDepth + 1)
      .map(([node]) => ({ x: terrain.xOf(node), y: terrain.yOf(node) }));
    const holderAt = sim.world.get(holder, Position);
    const holderNode = nodeOfPosition(holderAt.x, holderAt.y);
    expect(inside(terrain.nodeAt(holderNode.hx, holderNode.hy))).toBe(false);
    wallOver(sim, ring);
    const FRESH = { x: 50, y: 8 };
    placeResources(sim, [{ ...RESOURCE_SPOTS.mud, ...FRESH }]);
    sim.step();
    const radius = sim.world.get(holder, WorkFlag).radius;
    const reach = gathererReach(sim.world, ctxOf(sim), terrain);
    expect(reach.patchHarvestable(holder, flagNode, radius, (g) => g === MUD)).toBe(false);

    const flag = followFlag(sim, holder);
    expect(inside(terrain.nodeAt(flag.hx, flag.hy))).toBe(false);
  });

  it('never aims a clay flag at a deposit across water: the good is dry for the seat and the holder retires', () => {
    const sim = waterSim();
    placeHq(sim);
    placeResources(sim, [RESOURCE_SPOTS.mud]);
    spawnMen(sim, 1);
    sim.step();
    for (const c of collectModule.run(sim.world, ctxOf(sim), SEAT)) sim.enqueueSetup(c);
    sim.step();
    const [holder] = holdersOf(sim, MUD);
    const terrain = sim.terrain;
    if (holder === undefined || terrain === undefined) throw new Error('setup: the clay holder');

    // The home deposit is dug out; the only live ones stand on the far bank, where his own harvest search
    // from any flag would find nothing either.
    for (const e of sim.world.query(Resource)) sim.world.mut(e, Resource).remaining = 0;
    placeResources(
      sim,
      FAR_BANK.map((spot) => ({ ...RESOURCE_SPOTS.mud, ...spot })),
    );
    sim.step();
    const flag = sim.world.get(holder, WorkFlag);
    const flagAt = sim.world.get(flag.flag, Position);
    const reach = gathererReach(sim.world, ctxOf(sim), terrain);
    expect(
      reach.patchHarvestable(holder, nodeOfPosition(flagAt.x, flagAt.y), flag.radius, (g) => g === MUD),
    ).toBe(false);

    followFlag(sim, holder); // nothing on his bank to follow: a miss
    const decision = [...collectModule.run(sim.world, ctxOf(sim, COMPUTER_DECISION_INTERVAL_TICKS), SEAT)];
    expect(decision.filter((c) => 'entity' in c && c.entity === holder)).toEqual([
      { kind: 'setJob', entity: holder, jobType: BUILDER },
    ]);
    // Nobody is re-hired onto the far bank either.
    expect(decision.filter((c) => c.kind === 'setGatherGood' && c.goodType === MUD)).toEqual([]);
  });

  it('hires only an unmarried man as the scout', () => {
    const sim = aiSim();
    placeHq(sim);
    spawnMen(sim, 2);
    sim.step();
    const men = [...sim.world.query(Settler)]
      .filter((e) => sim.world.get(e, Settler).jobType === CIVILIST)
      .sort((a, b) => a - b);
    const [first, second] = men;
    if (first === undefined || second === undefined) throw new Error('setup: two men expected');
    // The lower-id man is married (spouse alive): the scout hire must skip him.
    sim.world.add(first, Marriage, { spouse: second, child: null });

    const commands = [...collectModule.run(sim.world, ctxOf(sim), SEAT)];
    const scoutHires = commands.filter((c) => c.kind === 'setJob').filter((c) => c.jobType === SCOUT);
    expect(scoutHires.map((c) => c.entity)).toEqual([second]);
  });

  it('claims the core builders of an open site ahead of the scout hire', () => {
    const sim = aiSim();
    placeHq(sim);
    sim.enqueueSetup({
      kind: 'placeBuilding',
      ...placing(sim.content, HOME_TYPE, VIKING),
      ...FIRST_WORKSHOP_SPOT,
      owner: SEAT,
      underConstruction: true,
    });
    spawnMen(sim, CORE_BUILDERS);
    sim.step();
    const commands = [...collectModule.run(sim.world, ctxOf(sim), SEAT)];
    const jobs = commands.flatMap((c) => (c.kind === 'setJob' ? [c.jobType] : []));
    expect(jobs).toEqual(Array.from({ length: CORE_BUILDERS }, () => BUILDER));
  });

  it("posts a food workshop's first hand ahead of an open site's core builders", () => {
    const content = bakingContent();
    const sim = aiSim(1, content);
    placeHq(sim);
    sim.enqueueSetup({
      kind: 'placeBuilding',
      ...placing(sim.content, HOME_TYPE, VIKING),
      ...FIRST_WORKSHOP_SPOT,
      owner: SEAT,
      underConstruction: true,
    });
    sim.enqueueSetup({
      kind: 'placeBuilding',
      ...placing(sim.content, BAKERY_TYPE, VIKING),
      ...SECOND_WORKSHOP_SPOT,
      owner: SEAT,
    });
    spawnMen(sim, CORE_BUILDERS);
    sim.step();
    const commands = [...collectModule.run(sim.world, { ...ctxOf(sim), content }, SEAT)];
    const bakery = entityOfBuilding(sim, BAKERY_TYPE);
    const hires = commands.filter((c) => c.kind === 'assignWorker' && c.building === bakery);
    expect(hires.map((c) => (c.kind === 'assignWorker' ? c.jobPriority : []))).toEqual([[BAKER]]);
    expect(commands.filter((c) => c.kind === 'setJob' && c.jobType === BUILDER)).toHaveLength(
      CORE_BUILDERS - 1,
    );
  });

  it('turns a working scout into a builder while an open site lacks its core builders', () => {
    const sim = aiSim();
    placeHq(sim);
    sim.enqueueSetup({
      kind: 'placeBuilding',
      ...placing(sim.content, HOME_TYPE, VIKING),
      ...FIRST_WORKSHOP_SPOT,
      owner: SEAT,
      underConstruction: true,
    });
    sim.enqueueSetup({ kind: 'spawnSettler', jobType: SCOUT, x: 4, y: 4, tribe: VIKING, owner: SEAT });
    sim.step();
    const scout = [...sim.world.query(Settler)].find((e) => sim.world.get(e, Settler).jobType === SCOUT);
    const commands = [...collectModule.run(sim.world, ctxOf(sim), SEAT)];
    expect(commands.filter((c) => c.kind === 'setJob')).toEqual([
      { kind: 'setJob', entity: scout, jobType: BUILDER },
    ]);
  });

  it('idles a seat without a built headquarters - no HQ, no AI', () => {
    const sim = aiSim();
    spawnMen(sim, 3);
    sim.step();
    expect([...collectModule.run(sim.world, ctxOf(sim), SEAT)]).toEqual([]);
  });
});

describe('flagSpotNear', () => {
  /** The one deposit standing on `sim`. */
  const depositOf = (sim: Simulation): Entity => {
    const [deposit] = sim.world.query(Resource);
    if (deposit === undefined) throw new Error('setup: a deposit');
    return deposit;
  };
  const groundOf = (sim: Simulation, origin: { hx: number; hy: number }) => {
    if (sim.terrain === undefined) throw new Error('mapped sim');
    return flagGround(
      sim.world,
      ctxOf(sim),
      sim.terrain,
      networkLimitAt(sim.world, sim.terrain, SEAT, origin.hx, origin.hy),
    );
  };

  it('walks round a wall: the flag goes where the gatherer reaches his deposit, not on its straight-line side', () => {
    // A wall of landscape blockers east of the deposit, gapped only far to the north, so the band nodes
    // toward the eastern origin lie a long walk from the work cells while the western ones lie a few
    // steps away.
    const MAP_NODES = 48;
    const resource = { hx: 20, hy: 24 };
    const wallColumn = resource.hx + 2;
    const wall: { hx: number; hy: number }[] = [];
    for (let hy = 6; hy < MAP_NODES; hy++) wall.push({ hx: wallColumn, hy });
    const sim = new Simulation({
      seed: 1,
      content: aiContent(),
      map: {
        ...grassNodeMap(MAP_NODES, MAP_NODES),
        landscapes: {
          types: [{ typeId: 1, walk: [{ dx: 0, dy: 0 }], build: [], groups: ['blocker'] }],
          placements: wall.map((at, id) => ({ id, typeId: 1, ...at, level: 0 })),
        },
      },
    });
    sim.enqueueSetup({
      kind: 'placeResource',
      good: MUD,
      x: resource.hx,
      y: resource.hy,
      remaining: 5,
      harvestAtomic: RESOURCE_SPOTS.mud.harvest,
    });
    sim.step();
    const origin = { hx: 40, hy: 24 };
    const spot = flagSpotNear(sim.world, groundOf(sim, origin), depositOf(sim), origin, new Set());
    if (spot === null) throw new Error('a spot beside the deposit');
    expect(spot.hx).toBeLessThan(wallColumn);
    expect(Math.abs(spot.hx - resource.hx) + Math.abs(spot.hy - resource.hy)).toBeLessThanOrEqual(
      FLAG_MAX_DISTANCE_NODES,
    );
  });

  it('never picks a node sealed in a pocket, though it is the only clear one beside the deposit', () => {
    // Landscape blockers fill every node out to the fallback reach but one, which they leave clear but
    // walled in: a flag there is a post no gatherer walks to.
    const MAP_NODES = 48;
    const FILL_REACH = 14; // past the band's fallback reach
    const resource = { hx: 24, hy: 24 };
    const pocket = { hx: resource.hx + FLAG_MIN_DISTANCE_NODES, hy: resource.hy };
    const blockers: { hx: number; hy: number }[] = [];
    for (let hy = resource.hy - FILL_REACH; hy <= resource.hy + FILL_REACH; hy++) {
      for (let hx = resource.hx - FILL_REACH; hx <= resource.hx + FILL_REACH; hx++) {
        const reach = Math.abs(hx - resource.hx) + Math.abs(hy - resource.hy);
        if (reach <= FILL_REACH && (hx !== pocket.hx || hy !== pocket.hy)) blockers.push({ hx, hy });
      }
    }
    const sim = new Simulation({
      seed: 1,
      content: aiContent(),
      map: {
        ...grassNodeMap(MAP_NODES, MAP_NODES),
        landscapes: {
          types: [{ typeId: 1, walk: [{ dx: 0, dy: 0 }], build: [], groups: ['blocker'] }],
          placements: blockers.map((at, id) => ({ id, typeId: 1, ...at, level: 0 })),
        },
      },
    });
    sim.enqueueSetup({
      kind: 'placeResource',
      good: MUD,
      x: resource.hx,
      y: resource.hy,
      remaining: 5,
      harvestAtomic: RESOURCE_SPOTS.mud.harvest,
    });
    sim.step();
    const origin = { hx: resource.hx, hy: 2 };

    expect(flagSpotNear(sim.world, groundOf(sim, origin), depositOf(sim), origin, new Set())).toBeNull();
  });

  it('never picks a node a landscape object blocks', () => {
    const MAP_NODES = 24;
    const resource = { hx: 12, hy: 12 };
    const withStoneAt = (stone?: { hx: number; hy: number }): Simulation =>
      new Simulation({
        seed: 1,
        content: aiContent(),
        map: {
          ...grassNodeMap(MAP_NODES, MAP_NODES),
          ...(stone === undefined
            ? {}
            : {
                landscapes: {
                  types: [{ typeId: 1, walk: [{ dx: 0, dy: 0 }], build: [], groups: ['blocker'] }],
                  placements: [{ id: 0, typeId: 1, ...stone, level: 0 }],
                },
              }),
        },
      });
    const spotIn = (sim: Simulation) => {
      sim.enqueueSetup({
        kind: 'placeResource',
        good: MUD,
        x: resource.hx,
        y: resource.hy,
        remaining: 5,
        harvestAtomic: RESOURCE_SPOTS.mud.harvest,
      });
      sim.step();
      return flagSpotNear(sim.world, groundOf(sim, resource), depositOf(sim), resource, new Set());
    };
    const open = spotIn(withStoneAt());
    if (open === null) throw new Error('open ground has a spot');

    const stoned = withStoneAt(open);
    const spot = spotIn(stoned);
    if (spot === null || stoned.terrain === undefined) throw new Error('a spot beside the stone');
    expect(spot).not.toEqual(open);
    expect(
      workFlagPlacementTest(
        stoned.world,
        stoned.content,
        stoned.terrain,
      )(stoned.terrain.nodeAt(spot.hx, spot.hy)),
    ).toBe(true);
  });
});

describe('unsealedResourceTest', () => {
  const MAP_NODES = 48;
  const SEALED = { hx: 16, hy: 24 };
  const OPEN = { hx: 36, hy: 24 };
  /** Nearer the sealed deposit than the open one, and clear of the wall. */
  const ORIGIN = { hx: 24, hy: 4 };
  /** The wall round the sealed deposit, as Manhattan rings: thicker than the longest step, so no walk
   *  slips through, and clear of the deposit's own stance cells. */
  const WALL_INNER = 3;
  const WALL_OUTER = 5;

  const walledSim = (deposits: readonly { hx: number; hy: number }[]): Simulation => {
    const wall: { hx: number; hy: number }[] = [];
    for (let hy = 0; hy < MAP_NODES; hy++) {
      for (let hx = 0; hx < MAP_NODES; hx++) {
        const reach = Math.abs(hx - SEALED.hx) + Math.abs(hy - SEALED.hy);
        if (reach >= WALL_INNER && reach <= WALL_OUTER) wall.push({ hx, hy });
      }
    }
    const sim = new Simulation({
      seed: 1,
      content: aiContent(),
      map: {
        ...grassNodeMap(MAP_NODES, MAP_NODES),
        landscapes: {
          types: [{ typeId: 1, walk: [{ dx: 0, dy: 0 }], build: [], groups: ['blocker'] }],
          placements: wall.map((at, id) => ({ id, typeId: 1, ...at, level: 0 })),
        },
      },
    });
    for (const at of deposits) {
      sim.enqueueSetup({
        kind: 'placeResource',
        good: MUD,
        x: at.hx,
        y: at.hy,
        remaining: 5,
        harvestAtomic: RESOURCE_SPOTS.mud.harvest,
      });
    }
    sim.step();
    return sim;
  };
  const groundOf = (sim: Simulation) => {
    if (sim.terrain === undefined) throw new Error('mapped sim');
    return flagGround(sim.world, ctxOf(sim), sim.terrain, null);
  };
  const depositAt = (sim: Simulation, at: { hx: number; hy: number }): Entity => {
    const found = [...sim.world.query(Resource)].find((e) => {
      const node = anchorNodeOf(sim.world, e);
      return node !== null && node.hx === at.hx && node.hy === at.hy;
    });
    if (found === undefined) throw new Error('setup: a deposit');
    return found;
  };

  it('skips a deposit walled into a pocket for the next nearest', () => {
    const sim = walledSim([SEALED, OPEN]);
    const unsealed = unsealedResourceTest(sim.world, ctxOf(sim), groundOf(sim), ORIGIN);

    expect(nearestLiveResource(sim.world, MUD, ORIGIN)).toBe(depositAt(sim, SEALED));
    expect(nearestLiveResource(sim.world, MUD, ORIGIN, unsealed)).toBe(depositAt(sim, OPEN));
  });
});
