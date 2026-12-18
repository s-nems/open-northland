import { ANIMAL_FLAG, type ContentSet } from '@open-northland/data';
import { describe, expect, it } from 'vitest';
import {
  Age,
  AnimalFlags,
  AttackOrder,
  Building,
  CoinDrillOrder,
  Female,
  Health,
  isWildlife,
  Marriage,
  MissionBehaviour,
  MissionObjectId,
  markGoalTeardown,
  missionRecords,
  NoRegeneration,
  Owner,
  ownerOf,
  Person,
  Position,
  Residence,
  Rider,
  ScriptedLook,
  Settler,
  Signpost,
  Stance,
  setCustomRules,
  TradeRoute,
  TradeShip,
  UnderConstruction,
  Vehicle,
  WildHabitat,
  YoungAnimal,
} from '../../../../src/components/index.js';
import type { Entity } from '../../../../src/ecs/world.js';
import { ONE, playerCommand, Simulation } from '../../../../src/index.js';
import { hexDistance, nodeOfPosition } from '../../../../src/nav/halfcell.js';
import { createSignpost, signpostNetwork } from '../../../../src/systems/index.js';
import { REGENERATION_HITPOINTS_PER_TICK } from '../../../../src/systems/lifecycle/needs/system.js';
import { ANIMAL_ADULT_AGE_TICKS } from '../../../../src/systems/livestock/growth.js';
import type { MissionResultOp } from '../../../../src/systems/missions/index.js';
import { missionObjects, SUCCESSFUL_IF } from '../../../../src/systems/missions/index.js';
import {
  animalBabyHitpoints,
  animalHitpoints,
  MILITARY_MODE,
  NO_LOOK,
} from '../../../../src/systems/readviews/index.js';
import { createVehicle } from '../../../../src/systems/vehicles/index.js';
import { houseRef, lookBuiltBy, nationOf, placing } from '../../../fixtures/buildings.js';
import { ctxOf } from '../../../fixtures/context.js';
import { grassNodeMap } from '../../../fixtures/terrain.js';
import { STAG, wildContent } from '../../../fixtures/wildlife.js';
import {
  FRANK,
  firingMission,
  firingSim,
  HUT,
  houseContent,
  LOAD_PASS,
  loadPassAfter,
  MAP_NODES,
  missionSim,
  PASS_TICKS,
  POINT,
  runLoadPass,
  SOLDIER,
  scriptedSim,
  spawn,
  stamped,
  VIKING,
  WILD,
  WOLF,
  WOODCUTTER,
} from '../support.js';

/**
 * The results that put entities on the map, take them off it, and change who owns or addresses them.
 * Every world here is a small grass lattice, because these opcodes read the map.
 */

function humansOf(sim: Simulation, player: number): Entity[] {
  return [...sim.world.query(Person)].filter((e) => ownerOf(sim.world, e) === player);
}

function buildings(sim: Simulation): Entity[] {
  return [...sim.world.query(Building)].sort((a, b) => a - b);
}

function only<T>(items: readonly T[]): T {
  expect(items).toHaveLength(1);
  const first = items[0];
  if (first === undefined) throw new Error('empty');
  return first;
}

/** Two ticks in, a spawned settler has moved into the home its line named. */
const BOUND = 2;
const HANDCART = 1;
const SCOUT = 27;
/** A scout's short walk to the cart's door, with margin. */
const BOARD_TICKS = 150;

/** The two ages an animal line names, `jobtypes.ini`'s animal jobs. */
const BABY_ANIMAL = 48;
const ADULT_ANIMAL = 49;

/** The fixture with a stag, whose two pools differ, and the two animal ages, which it lists none of. */
function agedContent(): ContentSet {
  const base = wildContent();
  const age = (typeId: number, id: string) => ({ typeId, id, allowedAtomics: [], forbiddenAtomics: [] });
  return {
    ...base,
    jobs: [...base.jobs, age(BABY_ANIMAL, 'baby_animal'), age(ADULT_ANIMAL, 'adult_animal')],
  };
}

const SET_HUMAN: Extract<MissionResultOp, { opcode: 'SetHuman' }> = {
  opcode: 'SetHuman',
  player: 2,
  tribe: VIKING,
  job: WOODCUTTER,
  point: POINT,
  humanId: 77,
  behaviour: 33,
};

describe('the spawn results', () => {
  it('places one settler for the owner, id and behaviour mask the line names', () => {
    const sim = firingSim([SET_HUMAN]);
    sim.run(LOAD_PASS);
    const spawned = only(missionObjects(sim.world, 77));
    expect(ownerOf(sim.world, spawned)).toBe(2);
    expect(sim.world.get(spawned, Settler).jobType).toBe(WOODCUTTER);
    expect(sim.world.get(spawned, MissionBehaviour).flags).toBe(33);
    expect(sim.world.has(spawned, Person)).toBe(true);
  });

  it('repeats the whole line `amount` times for SetHumanX', () => {
    const sim = firingSim([{ ...SET_HUMAN, opcode: 'SetHumanX', amount: 5 }]);
    sim.run(LOAD_PASS);
    expect(missionObjects(sim.world, 77)).toHaveLength(5);
  });

  it('dresses every person a line makes in the look of the group it puts them in', () => {
    const palettes = ['ghost'];
    const sim = firingSim([{ ...SET_HUMAN, opcode: 'SetHumanX', amount: 2, palettes }]);
    sim.run(LOAD_PASS);
    expect(missionObjects(sim.world, 77).map((e) => sim.world.get(e, ScriptedLook))).toEqual([
      { recipes: palettes },
      { recipes: palettes },
    ]);
  });

  it('places one animal per SetAnimal, and the wild slot leaves it ownerless', () => {
    const sim = firingSim([
      { opcode: 'SetAnimal', player: WILD, tribe: WOLF, job: 0, point: POINT, objectId: 12, behaviour: 0 },
    ]);
    sim.run(LOAD_PASS);
    const animal = only(missionObjects(sim.world, 12));
    expect(isWildlife(sim.world, animal)).toBe(true);
    expect(sim.world.has(animal, Owner)).toBe(false);
  });

  it('hands a scripted herd to a real player when the line names one', () => {
    const sim = firingSim([
      { opcode: 'SetAnimal', player: 3, tribe: WOLF, job: 0, point: POINT, objectId: 12, behaviour: 0 },
    ]);
    sim.run(LOAD_PASS);
    expect(ownerOf(sim.world, only(missionObjects(sim.world, 12)))).toBe(3);
  });

  it("gives a scripted animal the line's flags word, and youth at the young age", () => {
    const content = agedContent();
    const animal = { opcode: 'SetAnimal', player: WILD, tribe: STAG, point: POINT } as const;
    const sim = firingSim(
      [
        { ...animal, job: BABY_ANIMAL, objectId: 12, behaviour: ANIMAL_FLAG.NEVER_BREEDS },
        { ...animal, job: ADULT_ANIMAL, objectId: 13, behaviour: 0 },
      ],
      content,
    );
    sim.run(LOAD_PASS);
    const { world } = sim;
    const young = only(missionObjects(world, 12));
    const grown = only(missionObjects(world, 13));
    expect(world.get(young, AnimalFlags).bits).toBe(ANIMAL_FLAG.NEVER_BREEDS);
    expect(world.get(young, Health).max).toBe(animalBabyHitpoints(content, STAG));
    const { adultAt } = world.get(young, YoungAnimal);
    expect(adultAt > sim.tick && adultAt <= sim.tick + ANIMAL_ADULT_AGE_TICKS).toBe(true);
    expect([world.has(grown, AnimalFlags), world.has(grown, YoungAnimal)]).toEqual([false, false]);
    expect(world.get(grown, Health).max).toBe(animalHitpoints(content, STAG));
  });
});

describe('the house results', () => {
  it('builds at the point, finished and owned, carrying the line`s id', () => {
    const sim = firingSim(
      [
        {
          opcode: 'SetHouse',
          player: 1,
          houseName: houseRef(houseContent(), HUT, VIKING),
          level: 0,
          built: true,
          point: POINT,
          objectId: 5,
        },
      ],
      houseContent(),
    );
    sim.run(LOAD_PASS);
    const house = only(missionObjects(sim.world, 5));
    const at = sim.world.get(house, Position);
    expect(nodeOfPosition(at.x, at.y)).toEqual(POINT);
    expect(sim.world.get(house, Building).built).toBe(ONE);
    expect(ownerOf(sim.world, house)).toBe(1);
  });

  it('builds it for the civilization its line resolved, not the one the type suggests', () => {
    const sim = firingSim(
      [
        {
          opcode: 'SetHouse',
          player: 1,
          houseName: houseRef(houseContent(), HUT, FRANK),
          level: 0,
          built: true,
          point: POINT,
          objectId: 5,
        },
      ],
      houseContent(),
    );
    sim.run(LOAD_PASS);
    expect(nationOf(sim.content, sim.world.get(only(missionObjects(sim.world, 5)), Building))).toBe(FRANK);
  });

  it('reports a failure when the map names a house its content never declares', () => {
    const sim = firingSim(
      [
        {
          opcode: 'SetHouse',
          player: 1,
          houseName: { look: NO_LOOK, stage: 0 },
          level: 0,
          built: true,
          point: POINT,
          objectId: 5,
        },
      ],
      houseContent(),
    );
    sim.run(LOAD_PASS);
    expect(buildings(sim)).toHaveLength(0);
    expect(sim.events.current().filter((e) => e.kind === 'missionResultFailed')).toHaveLength(1);
  });

  it('raises a construction site when the line clears the built flag', () => {
    const sim = firingSim(
      [
        {
          opcode: 'SetHouse',
          player: 1,
          houseName: houseRef(houseContent(), HUT, VIKING),
          level: 0,
          built: false,
          point: POINT,
          objectId: 5,
        },
      ],
      houseContent(),
    );
    sim.run(LOAD_PASS);
    expect(sim.world.has(only(missionObjects(sim.world, 5)), UnderConstruction)).toBe(true);
  });

  it('steps aside to the nearest spot that fits', () => {
    const blocking: Extract<MissionResultOp, { opcode: 'SetHouse' }> = {
      opcode: 'SetHouse',
      player: 1,
      houseName: houseRef(houseContent(), HUT, VIKING),
      level: 0,
      built: true,
      point: POINT,
      objectId: 5,
    };
    // Two houses on one point: the reserved rings may not overlap, so the second steps aside.
    const sim = firingSim([blocking, { ...blocking, objectId: 6 }], houseContent());
    sim.run(LOAD_PASS);
    const second = sim.world.get(only(missionObjects(sim.world, 6)), Position);
    expect(nodeOfPosition(second.x, second.y)).not.toEqual(POINT);
    // Exactly the nearest spot the first house left buildable, the lowest node id among ties.
    const alone = firingSim([blocking], houseContent());
    alone.run(LOAD_PASS);
    const probe = alone.placementProbe(lookBuiltBy(alone.content, HUT, VIKING).id, { player: 1 });
    if (probe === null) throw new Error('mapped fixture');
    let expected: { hx: number; hy: number } | undefined;
    let best = Number.POSITIVE_INFINITY;
    for (let hy = 0; hy < MAP_NODES; hy++) {
      for (let hx = 0; hx < MAP_NODES; hx++) {
        const distance = hexDistance(POINT, { hx, hy });
        if (distance < best && probe.canPlace(hx, hy)) {
          best = distance;
          expected = { hx, hy };
        }
      }
    }
    expect(nodeOfPosition(second.x, second.y)).toEqual(expected);
  });

  it('reports a failure when nothing in reach fits', () => {
    // Every node's reserved ring runs off a lattice this small, so no spot in the band is buildable.
    const sim = new Simulation({
      seed: 1,
      content: houseContent(),
      map: grassNodeMap(2, 2),
      missions: {
        missions: [
          {
            successfullIf: SUCCESSFUL_IF.all,
            active: true,
            visible: false,
            goals: [],
            results: [
              {
                opcode: 'SetHouse',
                player: 1,
                houseName: houseRef(houseContent(), HUT, VIKING),
                level: 0,
                built: true,
                point: { hx: 0, hy: 0 },
                objectId: 5,
              },
            ],
          },
        ],
      },
    });
    sim.enqueueSetup({ kind: 'setMissionsEnabled', enabled: true });
    sim.run(LOAD_PASS);
    expect(buildings(sim)).toHaveLength(0);
    expect(sim.events.current().filter((e) => e.kind === 'missionResultFailed')).toEqual([
      { kind: 'missionResultFailed', mission: 0, opcode: 'SetHouse' },
    ]);
  });
});

describe('the removal results', () => {
  it('takes every human with the id off the board without a death cue', () => {
    const sim = firingSim([SET_HUMAN]);
    sim.run(LOAD_PASS);
    expect(missionObjects(sim.world, 77)).toHaveLength(1);

    const removing = firingSim([SET_HUMAN, { opcode: 'RemoveHumans', humanId: 77 }]);
    removing.run(LOAD_PASS);
    expect(missionObjects(removing.world, 77)).toHaveLength(0);
    expect(removing.events.current().filter((e) => e.kind === 'settlerDied')).toHaveLength(0);
  });

  it('reads id 0 as every human never given an id, of every player', () => {
    const sim = firingSim([{ opcode: 'RemoveHumans', humanId: 0 }]);
    spawn(sim, { player: 0 });
    spawn(sim, { player: 1 });
    spawn(sim, { player: 1, missionId: 77 });
    sim.run(LOAD_PASS);
    expect([...sim.world.query(Person)]).toEqual([stamped(sim, 77)]);
  });

  it('takes animals and houses the same way', () => {
    const sim = firingSim(
      [
        { opcode: 'SetAnimal', player: WILD, tribe: WOLF, job: 0, point: POINT, objectId: 12, behaviour: 0 },
        {
          opcode: 'SetHouse',
          player: 1,
          houseName: houseRef(houseContent(), HUT, VIKING),
          level: 0,
          built: true,
          point: POINT,
          objectId: 5,
        },
        { opcode: 'RemoveAnimals', objectId: 12 },
        { opcode: 'RemoveHouses', objectId: 5 },
      ],
      houseContent(),
    );
    sim.run(LOAD_PASS);
    expect(missionObjects(sim.world, 12)).toHaveLength(0);
    expect(buildings(sim)).toHaveLength(0);
  });

  it('leaves an animal of the same id standing when the line asks for houses', () => {
    const sim = firingSim([
      { opcode: 'SetAnimal', player: WILD, tribe: WOLF, job: 0, point: POINT, objectId: 9, behaviour: 0 },
      { opcode: 'RemoveHouses', objectId: 9 },
    ]);
    sim.run(LOAD_PASS);
    expect(missionObjects(sim.world, 9)).toHaveLength(1);
  });
});

describe('the ownership results', () => {
  /** A player-2 soldier living in a player-2 hut, and a script that waits for that binding. A job id
   *  outside the age classes, so the settler is an adult its home will take. */
  function housed(results: readonly MissionResultOp[]): { sim: Simulation; moved: Entity } {
    const sim = scriptedSim([firingMission(results)], houseContent());
    sim.enqueueSetup({
      kind: 'placeBuilding',
      ...placing(sim.content, HUT, VIKING),
      x: POINT.hx,
      y: POINT.hy,
      owner: 2,
    });
    sim.enqueueSetup({
      kind: 'spawnSettler',
      jobType: SOLDIER,
      tribe: VIKING,
      x: POINT.hx + 4,
      y: POINT.hy,
      owner: 2,
      missionId: 77,
      home: { x: POINT.hx, y: POINT.hy },
    });
    sim.run(BOUND);
    const moved = only(missionObjects(sim.world, 77));
    expect(sim.world.has(moved, Residence)).toBe(true);
    return { sim, moved };
  }

  it('hands the humans with an id to another player and cuts their bindings', () => {
    const { sim, moved } = housed([{ opcode: 'ChangeHumanPlayerId', humanId: 77, player: 4 }]);
    const terrain = sim.terrain;
    if (terrain === undefined) throw new Error('mapped fixture expected');
    const returnTo = terrain.nodeAt(POINT.hx, POINT.hy);
    sim.world.add(moved, CoinDrillOrder, {
      house: only(buildings(sim)),
      returnTo,
      stage: 'return',
      termTicksLeft: 0,
      enrolled: 0,
      seated: false,
    });
    loadPassAfter(sim, 0);
    expect(ownerOf(sim.world, moved)).toBe(4);
    expect(sim.world.has(moved, Residence)).toBe(false);
    expect(sim.world.has(moved, CoinDrillOrder)).toBe(false);
  });

  it("resizes a handed human's pool to his new seat's hitpoint rule, keeping his share of it", () => {
    const AI_SEAT = 4;
    const AI_HITPOINTS_PCT = 200;
    const { sim, moved } = housed([{ opcode: 'ChangeHumanPlayerId', humanId: 77, player: AI_SEAT }]);
    setCustomRules(sim.world, { aiHitpointsPct: AI_HITPOINTS_PCT, aiSeats: [AI_SEAT] });
    const stock = sim.world.get(moved, Health).max;
    sim.world.mut(moved, Health).hitpoints = stock / 2;
    loadPassAfter(sim, 0);
    expect(ownerOf(sim.world, moved)).toBe(AI_SEAT);
    // The pool doubles from half full to half of the new one; regeneration may add its tick on top.
    const health = sim.world.get(moved, Health);
    expect(health.max).toBe((stock * AI_HITPOINTS_PCT) / 100);
    expect(health.hitpoints - stock).toBeGreaterThanOrEqual(0);
    expect(health.hitpoints - stock).toBeLessThanOrEqual(REGENERATION_HITPOINTS_PER_TICK);
  });

  it('unhouses the residents of a house the script removes', () => {
    const HOUSE_ID = 5;
    const { sim, moved } = housed([{ opcode: 'RemoveHouses', objectId: HOUSE_ID }]);
    sim.world.add(only(buildings(sim)), MissionObjectId, { id: HOUSE_ID });
    loadPassAfter(sim, 0);
    expect(buildings(sim)).toHaveLength(0);
    expect(sim.world.has(moved, Residence)).toBe(false);
  });

  it('leaves a whole nation`s bindings alone when it changes flag', () => {
    const { sim, moved } = housed([{ opcode: 'ChangePlayerPlayerId', player: 2, otherPlayer: 5 }]);
    loadPassAfter(sim, 0);
    expect(ownerOf(sim.world, moved)).toBe(5);
    // The house moved with its owner, so the settler keeps living in it.
    expect(sim.world.has(moved, Residence)).toBe(true);
  });

  it('hands a whole player to another', () => {
    const sim = firingSim([
      SET_HUMAN,
      { ...SET_HUMAN, humanId: 78 },
      { opcode: 'ChangePlayerPlayerId', player: 2, otherPlayer: 5 },
    ]);
    sim.run(LOAD_PASS);
    expect(humansOf(sim, 2)).toHaveLength(0);
    expect(humansOf(sim, 5)).toHaveLength(2);
  });

  it('hands over only what stands inside the area', () => {
    const far = { hx: POINT.hx + 12, hy: POINT.hy };
    const sim = firingSim([
      SET_HUMAN,
      { ...SET_HUMAN, humanId: 78, point: far },
      { opcode: 'ChangePlayerIdInArea', player: 2, otherPlayer: 6, point: POINT, range: 3 },
    ]);
    sim.run(LOAD_PASS);
    expect(ownerOf(sim.world, only(missionObjects(sim.world, 77)))).toBe(6);
    expect(ownerOf(sim.world, only(missionObjects(sim.world, 78)))).toBe(2);
  });

  it('links the signposts a whole nation hands over to each other and to the receiver`s', () => {
    const sim = firingSim([{ opcode: 'ChangePlayerPlayerId', player: 2, otherPlayer: 5 }]);
    const terrain = sim.terrain;
    if (terrain === undefined) throw new Error('mapped fixture expected');
    const post = (d: number, player: number): Entity =>
      createSignpost(sim.world, terrain, terrain.nodeAt(POINT.hx + d, POINT.hy + d), player);
    // Two handed posts in link range of each other (36 nodes); the receiver's post is in range of the
    // first only (24 nodes, 60 from the second).
    const receiver = post(-16, 5);
    const first = post(0, 2);
    const second = post(24, 2);
    expect(sim.world.get(first, Signpost).links).toEqual([second]);

    sim.run(LOAD_PASS);

    expect(sim.world.get(first, Signpost).links).toEqual([receiver, second]);
    expect(sim.world.get(second, Signpost).links).toEqual([first]);
    expect(sim.world.get(receiver, Signpost).links).toEqual([first]);
  });

  it('moves a handed signpost from its old owner`s network into the new owner`s', () => {
    const sim = firingSim([
      { opcode: 'ChangePlayerIdInArea', player: 2, otherPlayer: 6, point: POINT, range: 3 },
    ]);
    const post = (hx: number, hy: number, player: number): Entity => {
      const terrain = sim.terrain;
      if (terrain === undefined) throw new Error('mapped fixture expected');
      return createSignpost(sim.world, terrain, terrain.nodeAt(hx, hy), player);
    };
    // Both neighbours stand inside the link range of the handed post and outside the area.
    const handed = post(POINT.hx, POINT.hy, 2);
    const oldNeighbour = post(POINT.hx, POINT.hy - 16, 2);
    const newNeighbour = post(POINT.hx, POINT.hy + 16, 6);
    expect(sim.world.get(handed, Signpost).links).toEqual([oldNeighbour]);

    sim.run(LOAD_PASS);

    expect(ownerOf(sim.world, handed)).toBe(6);
    expect(sim.world.get(handed, Signpost).links).toEqual([newNeighbour]);
    expect(sim.world.get(newNeighbour, Signpost).links).toEqual([handed]);
    expect(sim.world.get(oldNeighbour, Signpost).links).toEqual([]);
    const groups = new Set(
      signpostNetwork(sim.world)
        .get(6)
        ?.map((site) => site.group),
    );
    expect(groups.size).toBe(1);
  });

  it('cuts the bindings of the humans an area handover takes', () => {
    const { sim, moved } = housed([
      { opcode: 'ChangePlayerIdInArea', player: 2, otherPlayer: 6, point: POINT, range: 6 },
    ]);
    loadPassAfter(sim, 0);
    expect(ownerOf(sim.world, moved)).toBe(6);
    expect(sim.world.has(moved, Residence)).toBe(false);
  });

  it('ends the marriage of a handed human on both sides and leaves the wife her home', () => {
    for (const handedIsHusband of [true, false]) {
      const { sim, moved } = housed([{ opcode: 'ChangeHumanPlayerId', humanId: 77, player: 4 }]);
      sim.enqueueSetup({
        kind: 'spawnSettler',
        jobType: SOLDIER,
        tribe: VIKING,
        x: POINT.hx + 4,
        y: POINT.hy + 2,
        owner: 2,
      });
      sim.step();
      const stays = only(humansOf(sim, 2).filter((e) => e !== moved));
      sim.world.add(stays, Residence, { home: sim.world.get(moved, Residence).home, since: 0 });
      sim.world.add(handedIsHusband ? stays : moved, Female, { female: true });
      sim.world.add(moved, Marriage, { spouse: stays, child: null });
      sim.world.add(stays, Marriage, { spouse: moved, child: null });
      loadPassAfter(sim, 0);
      expect(sim.world.has(moved, Marriage)).toBe(false);
      expect(sim.world.has(stays, Marriage)).toBe(false);
      // Homes anchor on women: a wife left behind keeps hers, a husband left behind does not.
      expect(sim.world.has(stays, Residence)).toBe(handedIsHusband);
    }
  });

  it('frees a handed minor from its parents and a handed trader from its route', () => {
    const { sim, moved } = housed([{ opcode: 'ChangeHumanPlayerId', humanId: 77, player: 4 }]);
    spawn(sim, { player: 2, at: { hx: POINT.hx + 4, hy: POINT.hy + 2 }, missionId: 78 });
    spawn(sim, { player: 2, at: { hx: POINT.hx + 6, hy: POINT.hy + 2 }, missionId: 79 });
    sim.step();
    const [mother, father] = [stamped(sim, 78), stamped(sim, 79)];
    sim.world.add(moved, Age, { ticks: 0, asOf: null, stage: 'child' });
    sim.world.add(mother, Marriage, { spouse: father, child: moved });
    sim.world.add(father, Marriage, { spouse: mother, child: moved });
    sim.world.add(moved, TradeRoute, {
      stops: [],
      current: -1,
      agreement: -1,
      given: 0,
      received: 0,
      giveKeep: 0,
      takeUpTo: 0,
    });
    // The pin is all the release reads, so a handcart stands in for the route's ship.
    const pinned = createVehicle(sim.world, ctxOf(sim), {
      vehicleType: HANDCART,
      x: POINT.hx + 8,
      y: POINT.hy + 8,
      tribe: VIKING,
      owner: 2,
    });
    if (pinned === null) throw new Error('the fixture has no handcart');
    sim.world.add(moved, TradeShip, { vehicle: pinned, dockRetryAt: 0, failedDock: null, departure: null });
    sim.world.mut(pinned, Vehicle).hauler = moved;
    loadPassAfter(sim, 0);
    expect(sim.world.get(mother, Marriage)).toEqual({ spouse: father, child: null });
    expect(sim.world.get(father, Marriage)).toEqual({ spouse: mother, child: null });
    expect(sim.world.has(moved, TradeRoute)).toBe(false);
    expect(sim.world.has(moved, TradeShip)).toBe(false);
    expect(sim.world.get(pinned, Vehicle).hauler).toBeNull();
  });

  /** A player-2 handcart at the point with a player-2 scout, id 77, aboard it. */
  function crewed(results: readonly MissionResultOp[]): { sim: Simulation; cart: Entity; scout: Entity } {
    const sim = scriptedSim([firingMission(results)]);
    sim.enqueueSetup({ kind: 'setNeedsEnabled', enabled: false });
    const cart = createVehicle(sim.world, ctxOf(sim), {
      vehicleType: HANDCART,
      x: POINT.hx,
      y: POINT.hy,
      tribe: VIKING,
      owner: 2,
    });
    if (cart === null) throw new Error('the fixture has no handcart');
    spawn(sim, { player: 2, job: SCOUT, at: { hx: POINT.hx, hy: POINT.hy + 2 }, missionId: 77 });
    sim.step();
    const scout = stamped(sim, 77);
    sim.enqueue(playerCommand(2, { kind: 'attachToVehicle', entity: scout, vehicle: cart }));
    sim.step();
    sim.enqueue(playerCommand(2, { kind: 'boardVehicle', entity: scout }));
    sim.run(BOARD_TICKS);
    expect(sim.world.has(scout, Position)).toBe(false);
    return { sim, cart, scout };
  }

  it('orders a handed human out of a vehicle its old owner keeps', () => {
    const { sim, cart, scout } = crewed([{ opcode: 'ChangeHumanPlayerId', humanId: 77, player: 4 }]);
    loadPassAfter(sim, 0);
    expect(ownerOf(sim.world, scout)).toBe(4);
    expect(ownerOf(sim.world, cart)).toBe(2);
    expect(sim.world.has(scout, Rider)).toBe(false);
    expect(sim.world.has(scout, Position)).toBe(true);
    expect(sim.world.get(cart, Vehicle).passengers.every((seat) => seat === null)).toBe(true);
  });

  it('hands a crew aboard with its vehicle when the area takes the vehicle, seats kept', () => {
    const { sim, cart, scout } = crewed([
      { opcode: 'ChangePlayerIdInArea', player: 2, otherPlayer: 4, point: POINT, range: 3 },
    ]);
    loadPassAfter(sim, 0);
    expect(ownerOf(sim.world, cart)).toBe(4);
    expect(ownerOf(sim.world, scout)).toBe(4);
    expect(sim.world.get(scout, Rider).vehicle).toBe(cart);
  });

  it('stands a handed fighter down to guard its place, free to eat and sleep, whole nation or not', () => {
    const lines: MissionResultOp[] = [
      { opcode: 'ChangeHumanPlayerId', humanId: 77, player: 4 },
      { opcode: 'ChangePlayerPlayerId', player: 2, otherPlayer: 4 },
    ];
    for (const line of lines) {
      const { sim, moved } = housed([line]);
      spawn(sim, { player: 5, job: SOLDIER, at: { hx: POINT.hx + 8, hy: POINT.hy }, missionId: 78 });
      sim.step();
      const anchorCell = sim.world.get(moved, Stance).anchorCell;
      sim.world.add(moved, Stance, { mode: MILITARY_MODE.ATTACK, anchorCell });
      sim.world.add(moved, AttackOrder, { target: stamped(sim, 78) });
      sim.world.add(moved, NoRegeneration, { prohibited: true });
      runLoadPass(sim);
      expect(sim.world.get(moved, Stance)).toEqual({ mode: MILITARY_MODE.DEFEND, anchorCell });
      expect(sim.world.has(moved, AttackOrder)).toBe(false);
      expect(sim.world.has(moved, NoRegeneration)).toBe(false);
    }
  });

  it('leaves the owner store alone when a repeating line hands a house to its own owner', () => {
    const HOUSE_ID = 5;
    const sim = scriptedSim(
      [
        {
          ...firingMission([
            { opcode: 'ChangeHousesPlayerId', objectId: HOUSE_ID, player: 2 },
            { opcode: 'ActivateMission', missionIndex: 0 },
          ]),
          goals: [{ opcode: 'True' }],
        },
      ],
      houseContent(),
    );
    sim.enqueueSetup({
      kind: 'placeBuilding',
      ...placing(sim.content, HUT, VIKING),
      x: POINT.hx,
      y: POINT.hy,
      owner: 2,
      missionId: HOUSE_ID,
    });
    loadPassAfter(sim, 1);
    const generation = sim.world.componentGeneration(Owner);
    sim.run(PASS_TICKS);
    expect(missionRecords(sim.world)[0]?.fireCount).toBe(2);
    expect(ownerOf(sim.world, only(buildings(sim)))).toBe(2);
    expect(sim.world.componentGeneration(Owner)).toBe(generation);
  });

  it('tames at most the number of animals the line asks for', () => {
    const herd: MissionResultOp[] = [1, 2, 3].map((objectId) => ({
      opcode: 'SetAnimal',
      player: WILD,
      tribe: WOLF,
      job: 0,
      point: POINT,
      objectId,
      behaviour: 0,
    }));
    const sim = firingSim([
      ...herd,
      {
        opcode: 'ChangeAnimalPlayerIdInArea',
        player: WILD,
        tribe: WOLF,
        point: POINT,
        range: 6,
        amount: 2,
        otherPlayer: 7,
      },
    ]);
    sim.run(LOAD_PASS);
    const tamed = [...sim.world.query(Settler)].filter((e) => ownerOf(sim.world, e) === 7);
    expect(tamed).toHaveLength(2);
    // A tamed animal leaves the wild range it roamed.
    expect(tamed.some((e) => sim.world.has(e, WildHabitat))).toBe(false);
  });
});

describe('the object-id results', () => {
  it('renumbers every human of a player', () => {
    const sim = firingSim([
      SET_HUMAN,
      { ...SET_HUMAN, humanId: 78 },
      { opcode: 'ChangeMissionIdOfPlayer', player: 2, humanId: 99 },
    ]);
    sim.run(LOAD_PASS);
    expect(missionObjects(sim.world, 99)).toHaveLength(2);
    expect(missionObjects(sim.world, 77)).toHaveLength(0);
  });

  it('renumbers only the humans inside the range', () => {
    const far = { hx: POINT.hx + 12, hy: POINT.hy };
    const sim = firingSim([
      SET_HUMAN,
      { ...SET_HUMAN, humanId: 78, point: far },
      { opcode: 'ChangeHumanObjectIdInArea', player: 2, point: POINT, range: 3, humanId: 99 },
    ]);
    sim.run(LOAD_PASS);
    expect(missionObjects(sim.world, 99)).toHaveLength(1);
    expect(missionObjects(sim.world, 78)).toHaveLength(1);
  });

  it('leaves the id store alone when a repeating line renumbers a group to the id it holds', () => {
    const sim = missionSim([
      firingMission([SET_HUMAN, { opcode: 'ActivateMission', missionIndex: 1 }]),
      {
        successfullIf: SUCCESSFUL_IF.all,
        active: false,
        visible: false,
        goals: [{ opcode: 'True' }],
        results: [
          { opcode: 'ChangeMissionIdOfHumanInRange', player: 2, point: POINT, range: 3, humanId: 99 },
          { opcode: 'ActivateMission', missionIndex: 1 },
        ],
      },
    ]);
    sim.run(LOAD_PASS);
    expect(missionObjects(sim.world, 99)).toHaveLength(1);
    const generation = sim.world.componentGeneration(MissionObjectId);
    sim.run(PASS_TICKS);
    expect(missionRecords(sim.world)[1]?.fireCount).toBe(2);
    expect(missionObjects(sim.world, 99)).toHaveLength(1);
    expect(sim.world.componentGeneration(MissionObjectId)).toBe(generation);
  });

  it('clears the id when the line renumbers to nothing', () => {
    const sim = firingSim([SET_HUMAN, { opcode: 'ChangeMissionIdOfPlayer', player: 2, humanId: 0 }]);
    sim.run(LOAD_PASS);
    expect(missionObjects(sim.world, 77)).toHaveLength(0);
    expect([...sim.world.query(MissionObjectId)]).toHaveLength(0);
  });
});

describe('a seat off the map', () => {
  const OFF = 3;
  const ON = 4;
  const HANDED_ID = 77;
  const CATAPULT = 5;
  /** Soldiers, a catapult, a hut and a handover for `player`: everything a seat can be given. */
  const wave = (player: number, hx: number): MissionResultOp[] => [
    {
      opcode: 'SetHumanX',
      player,
      tribe: VIKING,
      job: SOLDIER,
      point: { hx, hy: POINT.hy },
      humanId: 0,
      behaviour: 0,
      amount: 2,
    },
    {
      opcode: 'SetVehicle',
      player,
      tribe: VIKING,
      vehicleType: CATAPULT,
      point: { hx, hy: POINT.hy },
      vehicleId: 0,
      withCaptain: false,
    },
    {
      opcode: 'SetHouse',
      player,
      houseName: houseRef(houseContent(), HUT, VIKING),
      level: 0,
      built: true,
      point: { hx, hy: POINT.hy + 12 },
      objectId: 0,
    },
    { opcode: 'ChangeHumanPlayerId', humanId: HANDED_ID, player },
  ];
  /** What each seat holds after a script gives both seats a wave, `OFF` second so its handover wins. */
  function givenTo(arrange: (sim: Simulation) => void): { off: number; on: number } {
    const sim = scriptedSim(
      [firingMission([...wave(ON, POINT.hx - 8), ...wave(OFF, POINT.hx + 8)])],
      houseContent(),
    );
    spawn(sim, { player: 0, missionId: HANDED_ID, at: { hx: POINT.hx, hy: POINT.hy - 12 } });
    arrange(sim);
    loadPassAfter(sim, 1);
    const count = (player: number): number =>
      [...sim.world.query(Owner)].filter((e) => ownerOf(sim.world, e) === player).length;
    return { off: count(OFF), on: count(ON) };
  }
  /** Two soldiers, a catapult and a hut. */
  const WAVE = 4;

  it('stands and hands a seat on the map what the script names', () => {
    expect(givenTo(() => {})).toEqual({ off: WAVE + 1, on: WAVE });
  });

  it('gives a seat the session left off nothing', () => {
    const left = givenTo((sim) => sim.enqueueSetup({ kind: 'setUnplayedSeats', players: [OFF] }));
    expect(left).toEqual({ off: 0, on: WAVE + 1 });
  });

  it('gives a seat the goal table took off the map nothing', () => {
    const fallen = givenTo((sim) => {
      sim.enqueueSetup({ kind: 'setMatchParticipants', players: [OFF, ON], victory: 'goals', goals: [] });
      sim.step();
      markGoalTeardown(sim.world, OFF);
    });
    expect(fallen).toEqual({ off: 0, on: WAVE + 1 });
  });
});
