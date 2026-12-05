import { type ContentSet, parseContentSet } from '@open-northland/data';
import { describe, expect, it } from 'vitest';
import {
  addCurrentAtomic,
  CurrentAtomic,
  JobAssignment,
  Settler,
  StayPoint,
  setProfessionProgression,
} from '../../../../src/components/index.js';
import type { Entity } from '../../../../src/ecs/world.js';
import { Simulation } from '../../../../src/index.js';
import { ownedBuildings } from '../../../../src/systems/ai-shared/seat-roster.js';
import { OPENING_HUNT_UNTIL_TICKS } from '../../../../src/systems/computer-player/game-phase.js';
import { DEFAULT_BUILD_ORDER, SeatSupply } from '../../../../src/systems/computer-player/index.js';
import {
  FOOD_SHORTAGE_HUNTERS,
  foodHunters,
} from '../../../../src/systems/computer-player/workforce/food.js';
import type { StaffingTally } from '../../../../src/systems/computer-player/workforce/tally.js';
import { HUNT_PREY_SCORE_CEILING } from '../../../../src/systems/conflict/hunting/index.js';
import { addFishSwarms } from '../../../../src/systems/economy/fish.js';
import { entityNode } from '../../../../src/systems/spatial/nodes.js';
import { placing } from '../../../fixtures/buildings.js';
import { withLooks } from '../../../fixtures/content/looks.js';
import { grassNodeMap } from '../../../fixtures/terrain.js';
import {
  aiSim,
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
  SCOUT,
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
const FAR_GAME_DX = 90;
const WIDE_MAP_NODES = 128;
/** A crew with men to spare once the opening posts and the builder reserve are filled. */
const SURPLUS_CREW = 16;
/** The fixture's eaten good, and a store of it that feeds every settler twice over. */
const FOOD = 3;
const FULL_LARDER = 200;

/** {@link huntingContent} plus a deer, a warrantable type and so game. */
function gameContent(): ContentSet {
  const base = huntingContent();
  return parseContentSet(
    withLooks({
      ...base,
      goods: [...base.goods, { typeId: MEAT, id: 'meat', weight: 1, atomics: { harvest: MEAT_HARVEST } }],
      tribes: [...base.tribes, { typeId: DEER, id: 'deer', kind: 'animal' }],
      animals: [...base.animals, { id: 'deer', tribeType: DEER, warrantable: true, hitpointsAdult: 1000 }],
    }),
  );
}

/** The hunter's general track, the original's id. */
const HUNTER_TRACK = 37;

/** {@link gameContent} under a technology table whose breeder only a hunter with ten kills discovers. */
function huntGatedContent(): ContentSet {
  const base = gameContent();
  return parseContentSet(
    withLooks({
      ...base,
      jobs: [...base.jobs, { typeId: BREEDER, id: 'breeder' }],
      jobExperience: [
        ...base.jobExperience,
        { typeId: HUNTER_TRACK, id: 'hunter_general', jobType: HUNTER, goodTypes: [], experienceFactor: 200 },
      ],
      tribes: base.tribes.map((t) =>
        t.typeId !== VIKING
          ? t
          : {
              ...t,
              technology: { houses: [] },
              jobEnables: [...t.jobEnables, { jobType: HUNTER, kind: 'job', targetId: BREEDER }],
              jobRequirements: [
                ...t.jobRequirements,
                {
                  requirement: 'need',
                  target: 'job',
                  targetId: BREEDER,
                  amount: 10,
                  experienceTypes: [HUNTER_TRACK],
                },
              ],
            },
      ),
    }),
  );
}

/** Game too tough to pick: its hit points alone reach the hunter's prey score ceiling. */
function toughGameContent(): ContentSet {
  const base = gameContent();
  return parseContentSet({
    ...base,
    animals: base.animals.map((a) =>
      a.tribeType === DEER ? { ...a, hitpointsAdult: HUNT_PREY_SCORE_CEILING } : a,
    ),
  });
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

/** A free fixture job id for {@link fishingGameContent}'s fisher, spelled `fisher` so its role reads. */
const FISHER = 22;
/** The fisher's cast and catch atomics, as the fishers' fixture gives them. */
const FISHER_ATOMICS = [36, 37, 38];
/** A fish swarm a few nodes off the headquarters, well inside a fishing trip from its door. */
const LAKE_SWARM = { hx: HQ_X + 4, hy: HQ_Y + 6 };

/** {@link gameContent} plus a fisher trade the headquarters seats, so a seat by the water plans fishing. */
function fishingGameContent(): ContentSet {
  const base = gameContent();
  return parseContentSet(
    withLooks({
      ...base,
      jobs: [...base.jobs, { typeId: FISHER, id: 'fisher', allowedAtomics: FISHER_ATOMICS }],
      buildings: base.buildings.map((b) =>
        b.typeId === HQ_TYPE ? { ...b, workers: [...b.workers, { jobType: FISHER, count: 3 }] } : b,
      ),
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
function postedHunt(content: ContentSet = gameContent()): {
  sim: Simulation;
  content: ContentSet;
  hunter: Entity;
  deer: Entity;
} {
  const sim = new Simulation({ seed: 1, content, map: grassNodeMap(64, 32) });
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

  it('hands the hunter back once the opening hunt clock runs out, game or no game', () => {
    const { sim, content, hunter } = postedHunt();
    expect(retirements(sim, content, hunter, OPENING_HUNT_UNTIL_TICKS - 1)).toEqual([]);
    expect(retirements(sim, content, hunter, OPENING_HUNT_UNTIL_TICKS)).toEqual([
      { kind: 'setJob', entity: hunter, jobType: BUILDER },
    ]);
  });

  it('keeps the hunter past the clock while his kills have still to open the breeder', () => {
    const { sim, content, hunter } = postedHunt(huntGatedContent());
    expect(retirements(sim, content, hunter, OPENING_HUNT_UNTIL_TICKS)).toEqual([]);
    setProfessionProgression(sim.world, false);
    expect(retirements(sim, content, hunter, OPENING_HUNT_UNTIL_TICKS)).toEqual([
      { kind: 'setJob', entity: hunter, jobType: BUILDER },
    ]);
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

  it("moves the hunter's ground to game in sight while his kills have still to open the breeder", () => {
    const content = huntGatedContent();
    const sim = new Simulation({ seed: 1, content, map: grassNodeMap(WIDE_MAP_NODES, 32) });
    placeHq(sim);
    spawnMen(sim, 4);
    const near = spawnDeer(sim, HQ_X + NEAR_GAME_DX, HQ_Y);
    for (const c of collectModule.run(sim.world, { ...ctxOf(sim), content }, SEAT))
      if (c.kind === 'assignWorker') sim.enqueueSetup(c);
    sim.step();
    const hunter = [...sim.world.query(Settler, JobAssignment)].find(
      (e) => sim.world.get(e, Settler).jobType === HUNTER,
    );
    if (hunter === undefined) throw new Error('expected a posted hunter');
    sim.world.destroy(near);
    const far = spawnDeer(sim, HQ_X + FAR_GAME_DX, HQ_Y);
    const commands = [...collectModule.run(sim.world, { ...ctxOf(sim), content }, SEAT)].filter(
      (c) => 'entity' in c && c.entity === hunter,
    );
    const at = sim.terrain?.coordsOf(entityNode(sim.world, sim.terrain, far));
    expect(commands).toEqual([{ kind: 'setWorkFlag', entity: hunter, x: at?.x, y: at?.y }]);
    // With no game left in sight he goes home as before.
    sim.world.destroy(far);
    expect(retirements(sim, content, hunter)).toEqual([{ kind: 'setJob', entity: hunter, jobType: BUILDER }]);
  });

  it('keeps a hunter mid-action even with the game gone', () => {
    const { sim, content, hunter, deer } = postedHunt();
    sim.world.destroy(deer);
    addCurrentAtomic(sim.world, hunter, {
      atomicId: MEAT_HARVEST,
      duration: 1,
      effect: { kind: 'sleep' },
      targetEntity: null,
      targetTile: null,
    });
    expect(retirements(sim, content, hunter)).toEqual([]);
  });

  it('posts nobody while no game grazes on the base hunting ground', () => {
    const content = gameContent();
    const sim = new Simulation({ seed: 1, content, map: grassNodeMap(WIDE_MAP_NODES, 32) });
    placeHq(sim);
    spawnMen(sim, 4);
    spawnDeer(sim, HQ_X + FAR_GAME_DX, HQ_Y);
    const commands = [...collectModule.run(sim.world, { ...ctxOf(sim), content }, SEAT)];
    expect(commands.filter((c) => c.kind === 'assignWorker')).toEqual([]);
  });

  it('posts nobody while the only game near the base is too tough for a hunter to pick', () => {
    const content = toughGameContent();
    const sim = new Simulation({ seed: 1, content, map: grassNodeMap(64, 32) });
    placeHq(sim);
    spawnMen(sim, 4);
    spawnDeer(sim, HQ_X + NEAR_GAME_DX, HQ_Y);
    const commands = [...collectModule.run(sim.world, { ...ctxOf(sim), content }, SEAT)];
    expect(commands.filter((c) => c.kind === 'assignWorker')).toEqual([]);
  });

  it('outranks the scout for the last spare man', () => {
    // The phase sits between the collectors and the scout hire, and neither the map's resources nor
    // the lattice matter to that order - with one man to hand, the hunt takes him and the scout post
    // waits for the next grown son.
    const content = gameContent();
    const sim = new Simulation({ seed: 1, content, map: grassNodeMap(64, 32) });
    placeHq(sim);
    spawnMen(sim, 1);
    spawnDeer(sim, HQ_X + NEAR_GAME_DX, HQ_Y);

    const commands = [...collectModule.run(sim.world, { ...ctxOf(sim), content }, SEAT)];
    expect(commands.filter((c) => c.kind === 'assignWorker')).toHaveLength(1);
    expect(commands.filter((c) => c.kind === 'setJob' && c.jobType === SCOUT)).toEqual([]);
  });

  it('hires nobody when the headquarters offers no hunter seat', () => {
    // The base fixture's HQ carries transport and collector slots only - an assignment that could
    // never take must not be issued every decision.
    const sim = aiSim();
    placeHq(sim);
    spawnMen(sim, 4);
    sim.step();
    expect(
      [...collectModule.run(sim.world, ctxOf(sim), SEAT)].filter((c) => c.kind === 'assignWorker'),
    ).toEqual([]);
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

  it('sends food hunters out from a seat by the water while its homes still rise and no fisher is hired', () => {
    const content = fishingGameContent();
    const sim = new Simulation({ seed: 1, content, map: grassNodeMap(64, 32) });
    placeHq(sim);
    spawnMen(sim, SURPLUS_CREW);
    spawnDeer(sim, HQ_X + NEAR_GAME_DX, HQ_Y);
    const terrain = sim.terrain;
    if (terrain === undefined) throw new Error('setup: no terrain');
    addFishSwarms(sim.world, terrain, [{ ...LAKE_SWARM, count: 5 }]);
    const ctx = { ...ctxOf(sim), content };
    const hq = entityOfBuilding(sim, HQ_TYPE);
    const commands = [...collectModule.run(sim.world, ctx, SEAT)];
    expect(commands.filter((c) => c.kind === 'setJob' && c.jobType === FISHER)).toEqual([]);
    const hires = commands.filter(
      (c) => c.kind === 'assignWorker' && c.building === hq && c.jobPriority[0] === HUNTER,
    );
    // The opening hunter and a food hunter: the water feeds nobody before a fisher is hired.
    expect(hires).toHaveLength(2);
  });
});
