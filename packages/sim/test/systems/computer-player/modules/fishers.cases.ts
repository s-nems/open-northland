import { type ContentSet, parseContentSet } from '@open-northland/data';
import { describe, expect, it } from 'vitest';
import {
  Female,
  FishSwarm,
  Position,
  Settler,
  Stockpile,
  WALK_RANGE_NODES,
} from '../../../../src/components/index.js';
import type { Entity } from '../../../../src/ecs/world.js';
import type { TerrainMap } from '../../../../src/index.js';
import { nodeOfPosition, positionOfNode, Simulation } from '../../../../src/index.js';
import { COMPUTER_DECISION_INTERVAL_TICKS } from '../../../../src/systems/ai-shared/cadence.js';
import { anchorNodeOf } from '../../../../src/systems/ai-shared/node-geometry.js';
import { SpareForce } from '../../../../src/systems/ai-shared/workforce/pool.js';
import { BUILDER_CAP } from '../../../../src/systems/computer-player/index.js';
import {
  allocateFishers,
  FISHER_FLAG_MAX_DISTANCE_NODES,
  fishingPlan,
} from '../../../../src/systems/computer-player/workforce/fisher.js';
import { claimFlagNode, flagGround } from '../../../../src/systems/computer-player/workforce/flag-spots.js';
import { addFishSwarms } from '../../../../src/systems/economy/fish.js';
import { liveWorkFlag } from '../../../../src/systems/economy/work-flag.js';
import { razeBuilding } from '../../../../src/systems/lifecycle/cleanup.js';
import { edibleGoodFormOf } from '../../../../src/systems/readviews/food.js';
import { networkLimitAt } from '../../../../src/systems/signposts/index.js';
import { aiContent } from '../../../fixtures/ai-content.js';
import { placing } from '../../../fixtures/buildings.js';
import { withLooks } from '../../../fixtures/content/looks.js';
import { personSpawnFields } from '../../../fixtures/settler.js';
import { grassNodeMap, waterColumnMap } from '../../../fixtures/terrain.js';
import {
  BUILDER,
  collectModule,
  ctxOf,
  entityOfBuilding,
  HOME_TYPE,
  HQ_TYPE,
  HQ_X,
  HQ_Y,
  placeHq,
  SEAT,
  STOCK_TYPE,
  spawnMen,
  VIKING,
} from '../support.js';

/** The fishers: flag-bound beside fished water within a fishing trip of a store's door. */

const FISHER = 22;
const FISH = 22;
/** A swarm a few nodes off the headquarters, well inside the shore search. */
const NEAR_SWARM = { hx: HQ_X + 4, hy: HQ_Y };
/** A swarm across the map, beyond a fishing trip from the headquarters door. */
const FAR_SWARM = { hx: 120, hy: 60 };
/** A swarm outside the fisher's own search from the door but inside a fishing trip. */
const TRIP_SWARM = { hx: HQ_X + 14, hy: HQ_Y + 14 };
/** A swarm along the headquarters row past every fishing trip, inside the near band a far fisher walks. */
const BAND_SWARM = { hx: HQ_X + 85, hy: HQ_Y };
/** A swarm inside a fishing trip along the headquarters row, but past a settler's signpost walk range. */
const REMOTE_SWARM = { hx: HQ_X + WALK_RANGE_NODES + 10, hy: HQ_Y };
/** The cell column of a river between the headquarters and {@link REMOTE_SWARM}, in the 64 x 32 cell map
 *  that matches the fishing seat's node lattice. */
const RIVER_CELL_COLUMN = 36;
/** A store east of the headquarters, inside its signpost reach, beside {@link STORE_SWARM}. */
const STORE_SPOT = { x: HQ_X + 30, y: HQ_Y };
/** A swarm a few nodes off {@link STORE_SPOT}, nearer it than {@link TRIP_SWARM} and farther from the
 *  headquarters than {@link TRIP_SWARM}. */
const STORE_SWARM = { hx: HQ_X + 34, hy: HQ_Y };
/** The most homes an opening's first wave raises; the seat hires no fisher before they stand. */
const OPENING_WAVE_HOMES = 5;
/** The row the opening's homes stand on, clear of every swarm and the spawn rows. */
const HOMES_ROW = HQ_Y + 28;
/** The fixture's woman trade. */
const WOMAN = 5;
/** Women past which one fisher's catch no longer carries the seat, so a second is hired. */
const WOMEN_FOR_TWO_FISHERS = 5;
/** Decisions the catch test runs: long enough for a walk to the shore and several casts. */
const FISHING_DECISIONS = 120;

/** Content with the fish good, the fisher's cast and catch atomics, and the headquarters stocking the
 *  catch and seating fishers, as the shipped stores do. The trade must be spelled `fisher`: the job role is
 *  read off the id slug. */
function fishingContent(): ContentSet {
  const base = aiContent();
  return parseContentSet(
    withLooks({
      ...base,
      goods: [...base.goods, { typeId: FISH, id: 'fish', weight: 1 }],
      jobs: [...base.jobs, { typeId: FISHER, id: 'fisher', allowedAtomics: [36, 37, 38] }],
      buildings: base.buildings.map((b) =>
        b.typeId === HQ_TYPE
          ? {
              ...b,
              workers: [...b.workers, { jobType: FISHER, count: 3 }],
              stock: [...b.stock, { goodType: FISH, capacity: 50, input: false }],
            }
          : b,
      ),
    }),
  );
}

function fishingSeat(
  men: number,
  swarms: readonly { hx: number; hy: number }[],
  count = 5,
  map: TerrainMap = grassNodeMap(128, 64),
  homesStand = true,
): Simulation {
  const content = fishingContent();
  const sim = new Simulation({ seed: 1, content, map });
  placeHq(sim);
  spawnMen(sim, men);
  if (homesStand) {
    for (let i = 0; i < OPENING_WAVE_HOMES; i++)
      sim.enqueueSetup({
        kind: 'placeBuilding',
        ...placing(sim.content, HOME_TYPE, VIKING),
        x: 4 + 4 * i,
        y: HOMES_ROW,
        owner: SEAT,
      });
  }
  sim.step();
  const terrain = sim.terrain;
  if (terrain === undefined) throw new Error('setup: no terrain');
  addFishSwarms(
    sim.world,
    terrain,
    swarms.map((swarm) => ({ ...swarm, count })),
  );
  return sim;
}

/** `count` women of the seat, on a row of their own. */
function addWomen(sim: Simulation, count: number): void {
  const before = new Set(sim.world.query(Settler));
  for (let i = 0; i < count; i++)
    sim.enqueueSetup({
      kind: 'spawnSettler',
      ...personSpawnFields(sim.content, WOMAN),
      x: 4 + 2 * i,
      y: HOMES_ROW - 4,
      tribe: VIKING,
      owner: SEAT,
    });
  sim.step();
  for (const e of sim.world.query(Settler)) if (!before.has(e)) sim.world.add(e, Female, { female: true });
}

function decide(sim: Simulation) {
  return [...collectModule.run(sim.world, { ...ctxOf(sim), content: fishingContent() }, SEAT)];
}

/** The decision's fisher hires: each a `setJob` to the trade with its flag planted by the next command. */
function fisherPosts(sim: Simulation) {
  const commands = decide(sim);
  return commands.flatMap((c, i) => {
    if (c.kind !== 'setJob' || c.jobType !== FISHER) return [];
    const flag = commands[i + 1];
    if (flag?.kind !== 'setWorkFlag' || flag.entity !== c.entity) throw new Error('a hire plants its flag');
    return [{ entity: c.entity, flag: { hx: flag.x, hy: flag.y } }];
  });
}

/** The decision's far fisher hires: each employed at a store as a fisher, his flag planted next. */
function farPosts(sim: Simulation) {
  const commands = decide(sim);
  return commands.flatMap((c, i) => {
    if (c.kind !== 'assignWorker' || c.jobPriority?.[0] !== FISHER) return [];
    const flag = commands[i + 1];
    if (flag?.kind !== 'setWorkFlag' || flag.entity !== c.entity) throw new Error('a hire plants its flag');
    return [{ entity: c.entity, building: c.building, flag: { hx: flag.x, hy: flag.y } }];
  });
}

function shoreOf(sim: Simulation, swarm: { hx: number; hy: number }): { hx: number; hy: number } {
  const terrain = sim.terrain;
  const e = [...sim.world.query(FishSwarm)].find((s) => {
    const at = sim.world.get(s, Position);
    return positionOfNode(swarm.hx, swarm.hy).x === at.x && positionOfNode(swarm.hx, swarm.hy).y === at.y;
  });
  const shore = e === undefined ? null : sim.world.get(e, FishSwarm).shore;
  if (shore === null || terrain === undefined) throw new Error('setup: the swarm has a shore');
  const { x, y } = terrain.coordsOf(shore);
  return { hx: x, hy: y };
}

function distance(a: { hx: number; hy: number }, b: { hx: number; hy: number }): number {
  return Math.abs(a.hx - b.hx) + Math.abs(a.hy - b.hy);
}

/** The catch banked in `store`, in the edible form a catch lands in hand as. */
function storedFish(sim: Simulation, store: Entity): number {
  return sim.world.get(store, Stockpile).amounts.get(edibleGoodFormOf(fishingContent(), FISH)) ?? 0;
}

function fishLeft(sim: Simulation): number {
  let left = 0;
  for (const e of sim.world.query(FishSwarm)) left += sim.world.get(e, FishSwarm).count;
  return left;
}

function drySwarms(sim: Simulation, swarms: readonly { hx: number; hy: number }[]): void {
  for (const e of sim.world.query(FishSwarm)) {
    const at = sim.world.get(e, Position);
    if (swarms.some((s) => positionOfNode(s.hx, s.hy).x === at.x && positionOfNode(s.hx, s.hy).y === at.y))
      sim.world.mut(e, FishSwarm).count = 0;
  }
}

function hireFisher(sim: Simulation): Entity {
  const [post] = fisherPosts(sim);
  if (post === undefined) throw new Error('expected a fisher post');
  for (const c of decide(sim)) sim.enqueueSetup(c);
  sim.step();
  return post.entity;
}

function flagNodeOf(sim: Simulation, e: Entity): { hx: number; hy: number } {
  const flag = liveWorkFlag(sim.world, e);
  if (flag === undefined) throw new Error('a fisher holds a live flag');
  const at = sim.world.get(flag.flag, Position);
  return nodeOfPosition(at.x, at.y);
}

describe('workforce module - the fishers', () => {
  it('posts one flag fisher early beside the water, the second only out of the top-ups', () => {
    const early = fishingSeat(4, [NEAR_SWARM]);
    const posts = fisherPosts(early);
    expect(posts).toHaveLength(1);
    const shore = shoreOf(early, NEAR_SWARM);
    for (const post of posts)
      expect(distance(post.flag, shore)).toBeLessThanOrEqual(FISHER_FLAG_MAX_DISTANCE_NODES);
    // Beyond the scout and the builder reserve the pool has men to spare, but one fisher carries few women.
    expect(fisherPosts(fishingSeat(BUILDER_CAP + 6, [NEAR_SWARM]))).toHaveLength(1);
    // More women than one catch carries take the second, on its own node.
    const grown = fishingSeat(BUILDER_CAP + 6, [NEAR_SWARM]);
    addWomen(grown, WOMEN_FOR_TWO_FISHERS);
    const two = fisherPosts(grown);
    expect(two).toHaveLength(2);
    expect(two[0]?.flag).not.toEqual(two[1]?.flag);
  });

  it('hires no fisher, near or far, before the opening homes stand', () => {
    const map = grassNodeMap(128, 64);
    expect(fisherPosts(fishingSeat(BUILDER_CAP + 6, [NEAR_SWARM], 5, map, false))).toEqual([]);
    expect(farPosts(fishingSeat(BUILDER_CAP + 6, [BAND_SWARM], 5, map, false))).toEqual([]);
  });

  it('hires no fisher while no fish swim within a trip of the door', () => {
    expect(fisherPosts(fishingSeat(BUILDER_CAP + 6, [FAR_SWARM]))).toEqual([]);
    expect(fisherPosts(fishingSeat(BUILDER_CAP + 6, [NEAR_SWARM], 0))).toEqual([]);
  });

  it('posts the flag on the store side of a shore a trip away', () => {
    const sim = fishingSeat(4, [TRIP_SWARM]);
    const [post] = fisherPosts(sim);
    const shore = shoreOf(sim, TRIP_SWARM);
    if (post === undefined) throw new Error('expected a fisher post');
    expect(distance(post.flag, shore)).toBeLessThanOrEqual(FISHER_FLAG_MAX_DISTANCE_NODES);
    expect(distance(post.flag, { hx: HQ_X, hy: HQ_Y })).toBeLessThanOrEqual(
      distance(shore, { hx: HQ_X, hy: HQ_Y }),
    );
  });

  it.each([
    ['near the door', NEAR_SWARM],
    ['a trip away', TRIP_SWARM],
  ])('gets a fisher hired far from water %s fishing', (_, swarm) => {
    // The spawned men stand across the map from the headquarters, outside the fisher's own search.
    const sim = fishingSeat(4, [swarm]);
    const before = fishLeft(sim);
    for (let i = 0; i < FISHING_DECISIONS && fishLeft(sim) === before; i++) {
      for (const c of decide(sim)) sim.enqueueSetup(c);
      for (let t = 0; t < COMPUTER_DECISION_INTERVAL_TICKS; t++) sim.step();
    }
    expect(fishLeft(sim)).toBeLessThan(before);
  });

  it('employs one far fisher at the headquarters for water past every trip, who walks his catch home', () => {
    const sim = fishingSeat(BUILDER_CAP + 6, [BAND_SWARM]);
    expect(fisherPosts(sim)).toEqual([]);
    const posts = farPosts(sim);
    expect(posts).toHaveLength(1);
    const [post] = posts;
    if (post === undefined) throw new Error('expected a far fisher post');
    expect(post.building).toBe(entityOfBuilding(sim, HQ_TYPE));
    expect(distance(post.flag, shoreOf(sim, BAND_SWARM))).toBeLessThanOrEqual(FISHER_FLAG_MAX_DISTANCE_NODES);

    const hq = entityOfBuilding(sim, HQ_TYPE);
    for (let i = 0; i < FISHING_DECISIONS && storedFish(sim, hq) === 0; i++) {
      for (const c of decide(sim)) sim.enqueueSetup(c);
      for (let t = 0; t < COMPUTER_DECISION_INTERVAL_TICKS; t++) sim.step();
      expect(farPosts(sim)).toEqual([]);
    }
    expect(storedFish(sim, hq)).toBeGreaterThan(0);
  });

  it('employs no far fisher beside water within a trip, fished out or not, and hands him back once his water runs dry', () => {
    const near = fishingSeat(BUILDER_CAP + 6, [NEAR_SWARM, BAND_SWARM]);
    expect(farPosts(near)).toEqual([]);
    drySwarms(near, [NEAR_SWARM]);
    expect(farPosts(near)).toEqual([]);
    const sim = fishingSeat(4, [BAND_SWARM]);
    const [post] = farPosts(sim);
    if (post === undefined) throw new Error('expected a far fisher post');
    for (const c of decide(sim)) sim.enqueueSetup(c);
    sim.step();
    drySwarms(sim, [BAND_SWARM]);
    expect(decide(sim).filter((c) => 'entity' in c && c.entity === post.entity)).toEqual([
      { kind: 'setJob', entity: post.entity, jobType: BUILDER },
    ]);
  });

  it('sends no fisher to a shore across water or past the signpost walk range', () => {
    expect(fisherPosts(fishingSeat(4, [REMOTE_SWARM]))).toHaveLength(1);
    expect(fisherPosts(fishingSeat(4, [REMOTE_SWARM], 5, waterColumnMap(64, 32, RIVER_CELL_COLUMN)))).toEqual(
      [],
    );
    const confined = fishingSeat(4, [REMOTE_SWARM]);
    confined.enqueueSetup({ kind: 'setSignpostNavigation', enabled: true });
    confined.step();
    expect(fisherPosts(confined)).toEqual([]);
  });

  it('sends no fisher to a shore a short line away but only walked to round a long river bend', () => {
    // The river leaves one cell row open at the foot of a map four times the headquarters' row deep.
    const sim = fishingSeat(4, [REMOTE_SWARM], 5, waterColumnMap(64, 64, RIVER_CELL_COLUMN, 1));
    const terrain = sim.terrain;
    if (terrain === undefined) throw new Error('setup: no terrain');
    const shore = shoreOf(sim, REMOTE_SWARM);
    expect(terrain.componentOf(terrain.nodeAt(shore.hx, shore.hy))).toBe(
      terrain.componentOf(terrain.nodeAt(HQ_X, HQ_Y + 2)),
    );
    expect(fisherPosts(sim)).toEqual([]);
  });

  it('keeps a posted fisher and his flag while fish swim in its reach, wherever he stands', () => {
    const sim = fishingSeat(4, [NEAR_SWARM]);
    const fisher = hireFisher(sim);
    sim.world.add(fisher, Position, positionOfNode(FAR_SWARM.hx, FAR_SWARM.hy));
    expect(decide(sim).filter((c) => 'entity' in c && c.entity === fisher)).toEqual([]);
    expect(fisherPosts(sim)).toEqual([]);
  });

  it('moves the flag of a fisher whose water ran dry to the next fished shore, then hands him back as a builder', () => {
    const sim = fishingSeat(4, [NEAR_SWARM, TRIP_SWARM]);
    const fisher = hireFisher(sim);
    expect(distance(flagNodeOf(sim, fisher), shoreOf(sim, NEAR_SWARM))).toBeLessThanOrEqual(
      FISHER_FLAG_MAX_DISTANCE_NODES,
    );

    drySwarms(sim, [NEAR_SWARM]);
    const moved = decide(sim).filter((c) => 'entity' in c && c.entity === fisher);
    expect(moved).toHaveLength(1);
    const [move] = moved;
    if (move?.kind !== 'setWorkFlag') throw new Error('expected the flag to move');
    expect(distance({ hx: move.x, hy: move.y }, shoreOf(sim, TRIP_SWARM))).toBeLessThanOrEqual(
      FISHER_FLAG_MAX_DISTANCE_NODES,
    );
    sim.enqueueSetup(move);
    sim.step();

    drySwarms(sim, [TRIP_SWARM]);
    expect(decide(sim).filter((c) => 'entity' in c && c.entity === fisher)).toEqual([
      { kind: 'setJob', entity: fisher, jobType: BUILDER },
    ]);
    expect(sim.world.get(fisher, Settler).jobType).toBe(FISHER);
  });
  it('moves a dry flag to the next stand whose bank still has a free node, before retiring the fisher', () => {
    const sim = fishingSeat(4, [NEAR_SWARM, TRIP_SWARM, STORE_SWARM]);
    const fisher = hireFisher(sim);
    // The store rises after his hire, so he fishes the headquarters' water.
    sim.enqueueSetup({
      kind: 'placeBuilding',
      ...placing(sim.content, STOCK_TYPE, VIKING),
      ...STORE_SPOT,
      owner: SEAT,
    });
    sim.step();
    drySwarms(sim, [NEAR_SWARM]);

    const ctx = { ...ctxOf(sim), content: fishingContent() };
    const terrain = sim.terrain;
    const baseNode = anchorNodeOf(sim.world, entityOfBuilding(sim, HQ_TYPE));
    if (terrain === undefined || baseNode === null) throw new Error('setup: mapped HQ missing');
    const plan = fishingPlan(
      sim.world,
      ctx,
      SEAT,
      flagGround(sim.world, ctx, terrain, networkLimitAt(sim.world, terrain, SEAT, baseNode.hx, baseNode.hy)),
      [fisher],
      1,
    );
    // The store beside its own water is the nearest stand; another decision phase has taken its bank.
    const store = shoreOf(sim, STORE_SWARM);
    expect(plan?.stands.map((stand) => terrain.coordsOf(stand.shore))).toEqual([
      { x: store.hx, y: store.hy },
      { x: shoreOf(sim, TRIP_SWARM).hx, y: shoreOf(sim, TRIP_SWARM).hy },
    ]);
    const taken = new Set<string>();
    const reach = FISHER_FLAG_MAX_DISTANCE_NODES;
    for (let dx = -reach; dx <= reach; dx++)
      for (let dy = -reach; dy <= reach; dy++) claimFlagNode(taken, { hx: store.hx + dx, hy: store.hy + dy });

    const moved = allocateFishers(sim.world, ctx, plan, new SpareForce([]), BUILDER, taken, 'first');
    expect(moved).toHaveLength(1);
    const [move] = moved;
    if (move?.kind !== 'setWorkFlag' || move.entity !== fisher) throw new Error('expected the flag to move');
    expect(distance({ hx: move.x, hy: move.y }, shoreOf(sim, TRIP_SWARM))).toBeLessThanOrEqual(
      FISHER_FLAG_MAX_DISTANCE_NODES,
    );
  });
  it("crews a baseless seat's site out of its surviving fishers", () => {
    const sim = fishingSeat(0, [NEAR_SWARM]);
    spawnMen(sim, 2, FISHER);
    sim.enqueueSetup({
      kind: 'placeBuilding',
      ...placing(sim.content, STOCK_TYPE, VIKING),
      ...STORE_SPOT,
      owner: SEAT,
      underConstruction: true,
    });
    sim.step();
    razeBuilding(sim.world, ctxOf(sim), entityOfBuilding(sim, HQ_TYPE));

    const hires = decide(sim).filter((c) => c.kind === 'setJob' && c.jobType === BUILDER);
    expect(hires.length).toBeGreaterThan(0);
  });
});
