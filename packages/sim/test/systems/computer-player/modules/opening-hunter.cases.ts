import { type ContentSet, parseContentSet } from '@open-northland/data';
import { describe, expect, it } from 'vitest';
import { CurrentAtomic, JobAssignment, Settler, StayPoint } from '../../../../src/components/index.js';
import type { Entity } from '../../../../src/ecs/world.js';
import { Simulation } from '../../../../src/index.js';
import { ownedBuildings } from '../../../../src/systems/ai-shared/seat-roster.js';
import { DEFAULT_BUILD_ORDER, SeatSupply } from '../../../../src/systems/computer-player/index.js';
import {
  FOOD_SHORTAGE_HUNTERS,
  foodHunters,
} from '../../../../src/systems/computer-player/workforce/food.js';
import type { StaffingTally } from '../../../../src/systems/computer-player/workforce/tally.js';
import { placing } from '../../../fixtures/buildings.js';
import { withLooks } from '../../../fixtures/content/looks.js';
import { grassNodeMap } from '../../../fixtures/terrain.js';
import {
  BAKERY_TOP_TYPE,
  BREEDER,
  BUILDER,
  collectModule,
  ctxOf,
  entityOfBuilding,
  HQ_TYPE,
  HQ_X,
  HQ_Y,
  HUNTER,
  huntingContent,
  placeHq,
  SEAT,
  STOCK_TYPE,
  spawnMen,
  VIKING,
} from '../support.js';

/** The opening hunt: one headquarters-employed hunter while game grazes near the base, until the clock
 *  ends it. */

const DEER = 14;
const MEAT = 8;
const MEAT_HARVEST = 34;
/** Node offsets from the headquarters: inside the base's hunting ground, and past its chase leash on a
 *  map wide enough to hold it. */
const NEAR_GAME_DX = 10;
/** A flag off the base, and game on that flag's ground but outside the base's. */
const FAR_FLAG_DX = 70;
const FAR_GAME_DX = 100;
/** A crew with men to spare once the opening posts and the builder reserve are filled. */
const SURPLUS_CREW = 16;
/** The fixture's eaten good, and a store of it that feeds every settler twice over. */
const FOOD = 3;
const FULL_LARDER = 200;

/** {@link huntingContent} plus a deer, a warrantable type and so game, whose meat the hunter takes. */
function gameContent(): ContentSet {
  const base = huntingContent();
  return parseContentSet(
    withLooks({
      ...base,
      goods: [...base.goods, { typeId: MEAT, id: 'meat', weight: 1, atomics: { harvest: MEAT_HARVEST } }],
      jobs: base.jobs.map((job) =>
        job.typeId === HUNTER ? { ...job, allowedAtomics: [MEAT_HARVEST] } : job,
      ),
      tribes: [...base.tribes, { typeId: DEER, id: 'deer', kind: 'animal' }],
      animals: [...base.animals, { id: 'deer', tribeType: DEER, warrantable: true, hitpointsAdult: 1000 }],
    }),
  );
}

/** A free fixture id for {@link animalFarmContent}'s farm. */
const ANIMAL_FARM_TYPE = 40;

/** {@link gameContent} plus an animal farm whose breeder makes the eaten good through `produces`, with
 *  no recipe, as the real farm butchers meat. */
function animalFarmContent(): ContentSet {
  const base = gameContent();
  return parseContentSet(
    withLooks({
      ...base,
      jobs: [...base.jobs, { typeId: BREEDER, id: 'breeder' }],
      buildings: [
        ...base.buildings,
        {
          typeId: ANIMAL_FARM_TYPE,
          id: 'work_animal_farm',
          kind: 'workplace',
          workers: [{ jobType: BREEDER, count: 1 }],
          produces: [FOOD],
        },
      ],
    }),
  );
}

function spawnDeer(sim: Simulation, x: number, y: number): Entity {
  sim.enqueueSetup({ kind: 'spawnAnimalHerd', tribe: DEER, x, y, count: 1 });
  sim.step();
  const deer = [...sim.world.query(StayPoint, Settler)].find((e) => sim.world.get(e, Settler).tribe === DEER);
  if (deer === undefined) throw new Error('expected a spawned deer');
  return deer;
}

/** A seat with an HQ, four men and a deer grazing beside it, its hunter already posted. */
function postedHunt(
  content: ContentSet = gameContent(),
  width = 64,
): {
  sim: Simulation;
  content: ContentSet;
  hunter: Entity;
  deer: Entity;
} {
  const sim = new Simulation({ seed: 1, content, map: grassNodeMap(width, 32) });
  placeHq(sim);
  spawnMen(sim, 4);
  const deer = spawnDeer(sim, HQ_X + NEAR_GAME_DX, HQ_Y);
  const ctx = { ...ctxOf(sim), content };
  for (const c of collectModule.run(sim.world, ctx, SEAT)) if (c.kind === 'assignWorker') sim.enqueueSetup(c);
  sim.step();
  const hunter = [...sim.world.query(Settler, JobAssignment)].find(
    (e) => sim.world.get(e, Settler).jobType === HUNTER,
  );
  if (hunter === undefined) throw new Error('expected a posted hunter');
  return { sim, content, hunter, deer };
}

function retirements(sim: Simulation, content: ContentSet, hunter: Entity, tick = 0): unknown[] {
  const ctx = { ...ctxOf(sim, tick), content };
  return [...collectModule.run(sim.world, ctx, SEAT)].filter(
    (c) => c.kind === 'setJob' && c.entity === hunter,
  );
}

describe('workforce module - the opening hunter', () => {
  it('calls the food hunters back once an animal farm making food through `produces` has its breeder', () => {
    const content = animalFarmContent();
    const sim = new Simulation({ seed: 1, content, map: grassNodeMap(64, 32) });
    placeHq(sim);
    sim.enqueueSetup({
      kind: 'placeBuilding',
      ...placing(sim.content, ANIMAL_FARM_TYPE, VIKING),
      x: HQ_X - 10,
      y: HQ_Y,
      owner: SEAT,
    });
    spawnMen(sim, SURPLUS_CREW);
    sim.step();
    const ctx = { ...ctxOf(sim), content };
    const owned = ownedBuildings(sim.world, SEAT);
    const supply = SeatSupply.of(sim.world, ctx, SEAT, owned, DEFAULT_BUILD_ORDER);
    const hunters = (tally: StaffingTally) =>
      foodHunters(sim.world, ctx, SEAT, owned, supply, tally, 0, false);
    expect(hunters(new Map())).toBe(FOOD_SHORTAGE_HUNTERS);
    const farm = entityOfBuilding(sim, ANIMAL_FARM_TYPE);
    expect(hunters(new Map([[farm, new Map([[BREEDER, 1]])]]))).toBe(0);
  });

  it('posts one headquarters hunter and keeps him while the game grazes and the clock runs', () => {
    const content = gameContent();
    const sim = new Simulation({ seed: 1, content, map: grassNodeMap(64, 32) });
    placeHq(sim);
    spawnMen(sim, 4);
    spawnDeer(sim, HQ_X + NEAR_GAME_DX, HQ_Y);
    const ctx = { ...ctxOf(sim), content };
    const hq = entityOfBuilding(sim, HQ_TYPE);

    const posts = [...collectModule.run(sim.world, ctx, SEAT)].filter((c) => c.kind === 'assignWorker');
    expect(posts).toHaveLength(1);
    expect(posts[0]).toMatchObject({ building: hq, jobPriority: [HUNTER] });
    for (const c of posts) sim.enqueueSetup(c);
    sim.step();

    // One post, not one per decision: the standing hunter is recognized and nobody else is drafted.
    const hunter = [...sim.world.query(Settler, JobAssignment)].find(
      (e) => sim.world.get(e, Settler).jobType === HUNTER,
    );
    if (hunter === undefined) throw new Error('expected a posted hunter');
    expect(sim.world.get(hunter, JobAssignment).workplace).toBe(hq);
    expect([...collectModule.run(sim.world, ctx, SEAT)].filter((c) => c.kind === 'assignWorker')).toEqual([]);

    // A built workshop tier ends nothing: the hunt runs on the clock and the game alone.
    sim.enqueueSetup({
      kind: 'placeBuilding',
      ...placing(sim.content, BAKERY_TOP_TYPE, VIKING),
      x: 36,
      y: 16,
      owner: SEAT,
    });
    sim.step();
    expect(
      [...collectModule.run(sim.world, ctx, SEAT)].filter((c) => c.kind === 'setJob' && c.entity === hunter),
    ).toEqual([]);
  });

  it('hands an idle hunter back early once no game is left in reach, and does not rehire', () => {
    const { sim, content, hunter, deer } = postedHunt();
    sim.world.destroy(deer);
    expect(sim.world.has(hunter, CurrentAtomic)).toBe(false);
    expect(retirements(sim, content, hunter)).toEqual([{ kind: 'setJob', entity: hunter, jobType: BUILDER }]);
    sim.enqueueSetup({ kind: 'setJob', entity: hunter, jobType: BUILDER });
    sim.step();
    const again = [...collectModule.run(sim.world, { ...ctxOf(sim), content }, SEAT)];
    expect(again.filter((c) => c.kind === 'assignWorker' && c.jobPriority?.includes(HUNTER))).toEqual([]);
  });

  it('keeps a hunter whose flag moved off the base while game grazes round the flag', () => {
    const { sim, content, hunter, deer } = postedHunt(gameContent(), 192);
    sim.world.destroy(deer);
    sim.enqueueSetup({ kind: 'setWorkFlag', entity: hunter, x: HQ_X + FAR_FLAG_DX, y: HQ_Y });
    spawnDeer(sim, HQ_X + FAR_GAME_DX, HQ_Y);
    expect(retirements(sim, content, hunter)).toEqual([]);
  });

  it('sends food hunters out while the store runs short of food, and calls them back once it fills', () => {
    const content = gameContent();
    const sim = new Simulation({ seed: 1, content, map: grassNodeMap(64, 32) });
    placeHq(sim);
    spawnMen(sim, SURPLUS_CREW);
    spawnDeer(sim, HQ_X + NEAR_GAME_DX, HQ_Y);
    const ctx = { ...ctxOf(sim), content };
    const hq = entityOfBuilding(sim, HQ_TYPE);
    const hires = [...collectModule.run(sim.world, ctx, SEAT)].filter(
      (c) => c.kind === 'assignWorker' && c.building === hq && c.jobPriority[0] === HUNTER,
    );
    // The opening hunter, and a food hunter out of the men the other posts leave.
    expect(hires).toHaveLength(2);
    for (const c of hires) sim.enqueueSetup(c);
    sim.step();
    const hunters = [...sim.world.query(Settler, JobAssignment)].filter(
      (e) => sim.world.get(e, Settler).jobType === HUNTER,
    );
    expect(hunters).toHaveLength(2);

    // A full store feeds the seat: one hunter goes back, the other keeps the opening post.
    sim.enqueueSetup({
      kind: 'placeBuilding',
      ...placing(sim.content, STOCK_TYPE, VIKING),
      x: HQ_X - 10,
      y: HQ_Y,
      owner: SEAT,
      initialGoods: [{ good: FOOD, amount: FULL_LARDER }],
    });
    sim.step();
    const back = [...collectModule.run(sim.world, ctx, SEAT)].filter(
      (c) => c.kind === 'setJob' && hunters.includes(c.entity),
    );
    expect(back).toHaveLength(1);
  });
});
