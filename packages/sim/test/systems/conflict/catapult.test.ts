import {
  type ContentSet,
  hexDistanceBetween,
  MISSION_BEHAVIOUR,
  parseContentSet,
} from '@open-northland/data';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  addPerson,
  Building,
  CurrentAtomic,
  diplomacyStance,
  Engagement,
  Equipment,
  FOG_MODE,
  Health,
  Owner,
  Palisade,
  Position,
  Projectile,
  Resting,
  SettlerProgress,
  Stance,
  seatPassenger,
  setDiplomacyStance,
  stampMissionBehaviour,
  UnreachableTargets,
  Vehicle,
  VehicleDrive,
  VehicleMarchRoute,
  VehicleOrderQueue,
  vehicleCommander,
  wasAttackedBy,
} from '../../../src/components/index.js';
import type { Entity } from '../../../src/ecs/world.js';
import {
  checkInvariants,
  exportSaveGame,
  fx,
  type HalfCellNode,
  halfCellMapFromCells,
  nodeOfPosition,
  ONE,
  parseSaveGame,
  playerCommand,
  positionOfNode,
  restoreSimulation,
  type SimEvent,
  Simulation,
  serializeSaveGame,
  type TerrainMap,
} from '../../../src/index.js';
import { findPath } from '../../../src/nav/pathfinding/index.js';
import { combatSystem } from '../../../src/systems/conflict/combat.js';
import { VEHICLE_SHOT_SETTLE_TICKS } from '../../../src/systems/conflict/engage-vehicle.js';
import { projectileSystem } from '../../../src/systems/conflict/projectile.js';
import { isFleeThreat } from '../../../src/systems/conflict/targeting.js';
import { UNREACHABLE_TARGET_MEMO_SIZE } from '../../../src/systems/conflict/unreachable-targets.js';
import { VEHICLE_PRIORITY_REACH_POINTS } from '../../../src/systems/conflict/vehicle-targets.js';
import { stampResourceFootprintData } from '../../../src/systems/footprint/index.js';
import { REGENERATION_HITPOINTS_PER_TICK } from '../../../src/systems/lifecycle/needs/index.js';
import { missionGroupGone } from '../../../src/systems/missions/targets.js';
import {
  FIGHT_EXPERIENCE_FULL_UNITS,
  FIGHT_EXPERIENCE_TYPE,
} from '../../../src/systems/progression/index.js';
import { ARMOR_MATERIAL, MILITARY_MODE, settlerIdentity } from '../../../src/systems/readviews/index.js';
import { resolveCombatHit } from '../../../src/systems/settlers/atomics/effects/combat/hit/resolution.js';
import { boardRider, createVehicle } from '../../../src/systems/vehicles/index.js';
import { FogState, SIEGE_SHOT_SIGHT_NODES } from '../../../src/systems/vision/index.js';
import { standingHouse } from '../../fixtures/buildings.js';
import { withLooks } from '../../fixtures/content/looks.js';
import { TEST_MANIFEST } from '../../fixtures/content.js';
import { ctxOf } from '../../fixtures/context.js';
import { routeAhead } from '../../fixtures/vehicle-route.js';

// The catapult's fight (docs/formats/VEHICLES.md "Catapult"): the stance scans, the band's back-off
// and approach, the scatter roll, the ground burst on whatever stands on the landing node (the owner's
// own men included), wall demolition by the house column, and vehicles as targets of
// every other weapon.

const VIKING = 1;
const IDLE = 0;
const SOLDIER = 31; // `soldier_unarmed`: a fighter trade, so it may crew the catapult
const ARCHER = 40;
const CATAPULT_JOB = 54;
const P1 = 1;
const P2 = 2;
const P3 = 3;
const GRASS = 0;
const WATER = 1;
const HANDCART = 1;
const CATAPULT = 5;
/** The fixture catapult's `logicsize`: the hex-disc radius its body covers. */
const CATAPULT_LOGIC_SIZE = 1;
const HOME = 3;
const HEADQUARTERS = 4;
/** A tower whose wall row runs eight map points east of its anchor. */
const LONG_TOWER = 6;
const LONG_TOWER_WALLS = [0, 1, 2, 3, 4, 5, 6, 7].map((dx) => ({ dx, dy: 0 }));
const WALL_TYPE = 1;
/** A 100-valency wall in hitpoints. */
const WALL_HITPOINTS = 10_000;
/** The extracted catapult row (`weapons.ini` type 21). */
const CATAPULT_WEAPON = 21;
const CATAPULT_MAIN_TYPE = 7;
const CATAPULT_MIN_RANGE = 8;
const CATAPULT_MAX_RANGE = 24;
const CATAPULT_VS_BARE = 8000;
const CATAPULT_VS_VEHICLE = 350;
const CATAPULT_VS_HOUSE = 3625;
/** The catapult's attack clip (`atomicanimations.ini` `viking_catapult_attack`: `length 48`, `event 1 25`). */
const VEHICLE_ATTACK_CLIP_TICKS = 48;
const VEHICLE_ATTACK_EVENT_FRAME = 1;
/** The clip tick the stone leaves at: its attack event, held back while the vehicle settles. */
const SHOT_FRAME = VEHICLE_ATTACK_EVENT_FRAME + VEHICLE_SHOT_SETTLE_TICKS;
const ATTACK_ATOMIC = 81;
const ATOMIC_EVENT_ATTACK = 25;
/** Every armor material a weapon row lists damage for. */
const ALL_MATERIALS = Object.values(ARMOR_MATERIAL);
/** The row's `createsmoke 1` / `smokelifetime 20`. */
const CATAPULT_SMOKE_TICKS = 20;
/** 16 map points at `speed 3`: `16 * 8 / 3` ticks of flight. */
const SIXTEEN_POINT_FLIGHT_TICKS = 42;
const BOW_VS_VEHICLE = 40;
const MACE_VS_VEHICLE = 40;
/** A commander this practised never scatters: the roll (0..99) can never exceed `skill + 10`. */
const MASTER_SKILL = 100;
/** The most map points one lattice edge, a vehicle's leg, spans. */
const LEG_MAX_POINTS = 2;
/** Enough ticks for a stone to be loosed and land from anywhere in the band. */
const SHOT_TICKS = 120;
/** A house no run of stones brings down, so a long shot series keeps its mark. */
const TOUGH_HOUSE = 1_000_000;
/** A strength amulet: a person's blow deals 3/2. */
const AMULET_STRENGTH = 25;

function siegeContent(): ContentSet {
  return parseContentSet(
    withLooks({
      manifest: TEST_MANIFEST,
      goods: [
        { typeId: 0, id: 'none' },
        {
          typeId: AMULET_STRENGTH,
          id: 'amulet_strength',
          weight: 0,
          equip: { category: 'misc', damageDealtPct: 150 },
        },
      ],
      jobs: [
        { typeId: 0, id: 'idle' },
        { typeId: SOLDIER, id: 'soldier_unarmed' },
        { typeId: ARCHER, id: 'soldier_bow_short', baseJob: SOLDIER },
        { typeId: CATAPULT_JOB, id: 'vehicle_catapult' },
      ],
      buildings: [
        { typeId: HOME, id: 'home', kind: 'home', hitpoints: 10_000 },
        { typeId: HEADQUARTERS, id: 'headquarters', kind: 'storage', hitpoints: 10_000 },
        {
          typeId: LONG_TOWER,
          id: 'long_tower',
          kind: 'tower',
          hitpoints: 10_000,
          workers: [{ jobType: ARCHER, count: 1 }],
          footprint: { blocked: LONG_TOWER_WALLS },
        },
      ],
      landscape: [
        { typeId: GRASS, id: 'grass', walkable: true, buildable: true },
        { typeId: WATER, id: 'water', walkable: false, buildable: false },
      ],
      vehicles: [
        {
          typeId: HANDCART,
          id: 'handcart',
          jobId: 50,
          stockSlots: 15,
          logicSize: 0,
          passengerJobs: [SOLDIER],
          hitpoints: 100,
        },
        {
          typeId: CATAPULT,
          id: 'catapult',
          jobId: CATAPULT_JOB,
          stockSlots: 0,
          logicSize: 1,
          passengerJobs: [SOLDIER],
          hitpoints: 3000,
        },
      ],
      weapons: [
        {
          typeId: 7,
          id: 'mace',
          tribeType: VIKING,
          jobType: SOLDIER,
          mainType: 3,
          minRange: 1,
          maxRange: 2,
          damage: { '0': 40, '6': MACE_VS_VEHICLE, '7': 25 },
        },
        {
          typeId: CATAPULT_WEAPON,
          id: 'catapult',
          tribeType: VIKING,
          jobType: CATAPULT_JOB,
          mainType: CATAPULT_MAIN_TYPE,
          munitionType: 2,
          speed: 3,
          damageType: 2,
          hitSelf: true,
          minRange: CATAPULT_MIN_RANGE,
          maxRange: CATAPULT_MAX_RANGE,
          damage: { '0': CATAPULT_VS_BARE, '6': CATAPULT_VS_VEHICLE, '7': CATAPULT_VS_HOUSE },
          hitSounds: { '0': 90, '6': 90, '7': 90 },
          impactSmokeTicks: CATAPULT_SMOKE_TICKS,
        },
        {
          typeId: 16,
          id: 'short_bow',
          tribeType: VIKING,
          jobType: ARCHER,
          mainType: 6,
          munitionType: 1,
          speed: 8,
          minRange: 3,
          maxRange: 15,
          damage: { '0': 500, '6': BOW_VS_VEHICLE, '7': 100 },
        },
      ],
      tribes: [
        {
          typeId: VIKING,
          id: 'viking',
          kind: 'civilization',
          atomicBindings: [
            { jobType: SOLDIER, atomicId: ATTACK_ATOMIC, animation: 'viking_attack' },
            { jobType: ARCHER, atomicId: ATTACK_ATOMIC, animation: 'viking_attack' },
            { jobType: CATAPULT_JOB, atomicId: ATTACK_ATOMIC, animation: 'viking_catapult_attack' },
          ],
        },
      ],
      atomicAnimations: [
        {
          id: 'viking_attack',
          name: 'viking_attack',
          length: 4,
          events: [{ at: 4, type: ATOMIC_EVENT_ATTACK }],
        },
        {
          id: 'viking_catapult_attack',
          name: 'viking_catapult_attack',
          length: VEHICLE_ATTACK_CLIP_TICKS,
          events: [{ at: VEHICLE_ATTACK_EVENT_FRAME, type: ATOMIC_EVENT_ATTACK }],
        },
      ],
    }),
  );
}

/** A grass map; `walls` adds the one-node wall row a `placePalisade` stands up. */
function grass(width: number, height: number, walls = false): TerrainMap {
  const map = halfCellMapFromCells({ width, height, typeIds: new Array(width * height).fill(GRASS) });
  if (!walls) return map;
  const wall = { maxHitpoints: WALL_HITPOINTS, repairPerStrike: 1, construction: [] };
  return {
    ...map,
    landscapes: {
      types: [{ typeId: WALL_TYPE, walk: [{ dx: 0, dy: 0 }], build: [], groups: [], wall }],
      placements: [],
    },
  };
}

/** Grass with a water strait over the cell columns `[from, to)`. */
function strait(width: number, height: number, from: number, to: number): TerrainMap {
  const typeIds = Array.from({ length: width * height }, (_, i) =>
    i % width >= from && i % width < to ? WATER : GRASS,
  );
  return halfCellMapFromCells({ width, height, typeIds });
}

function sim(map: TerrainMap, seed = 1): Simulation {
  return new Simulation({ seed, content: siegeContent(), map });
}

/** A fighter standing on node (hx, hy), in the ATTACK stance like a fresh soldier. */
function fighterAt(s: Simulation, hx: number, hy: number, owner: number, jobType = SOLDIER): Entity {
  const e = s.world.create();
  s.world.add(e, Position, positionOfNode(hx, hy));
  addPerson(s.world, e, {
    tribe: VIKING,
    jobType,
    hunger: fx.fromInt(0),
    fatigue: fx.fromInt(0),
    piety: fx.fromInt(0),
    enjoyment: fx.fromInt(0),
  });
  s.world.add(e, Health, { hitpoints: 100_000, max: 100_000 });
  s.world.add(e, Owner, { player: owner });
  s.world.add(e, Stance, { mode: MILITARY_MODE.ATTACK, anchorCell: null });
  return e;
}

function houseAt(
  s: Simulation,
  hx: number,
  hy: number,
  owner: number,
  hitpoints = 10_000,
  buildingType = HOME,
): Entity {
  const e = s.world.create();
  s.world.add(e, Position, positionOfNode(hx, hy));
  s.world.add(e, Building, { ...standingHouse(s.content, buildingType, VIKING), built: ONE, level: 0 });
  s.world.add(e, Health, { hitpoints, max: hitpoints });
  s.world.add(e, Owner, { player: owner });
  return e;
}

/** A crewed catapult at node (hx, hy): its commander is seated and aboard before tick zero, with the
 *  given catapult experience. */
function catapultAt(s: Simulation, hx: number, hy: number, owner: number, skill = MASTER_SKILL): Entity {
  const e = createVehicle(s.world, ctxOf(s), { vehicleType: CATAPULT, x: hx, y: hy, tribe: VIKING, owner });
  if (e === null) throw new Error('catapult type missing');
  const commander = fighterAt(s, hx - 3, hy, owner);
  s.world.mut(commander, Stance).mode = MILITARY_MODE.IGNORE;
  if (skill > 0)
    s.world.mut(commander, SettlerProgress).experience.set(FIGHT_EXPERIENCE_TYPE.CATAPULT, skill);
  expect(seatPassenger(s.world, e, commander)).toBe(true);
  boardRider(s.world, commander, e);
  return e;
}

/** A hull no run of blows breaks, so a catapult outlasts the men battering it. */
function toughen(s: Simulation, e: Entity): void {
  s.world.mut(e, Health).hitpoints = TOUGH_HOUSE;
  s.world.mut(e, Health).max = TOUGH_HOUSE;
}

function anchorOf(s: Simulation, e: Entity): HalfCellNode {
  const p = s.world.get(e, Position);
  return nodeOfPosition(p.x, p.y);
}

function collect(
  s: Simulation,
  ticks: number,
  kinds: readonly SimEvent['kind'][],
  afterTick?: () => void,
): SimEvent[] {
  const out: SimEvent[] = [];
  for (let i = 0; i < ticks; i++) {
    s.step();
    for (const ev of s.events.current()) if (kinds.includes(ev.kind)) out.push(ev);
    afterTick?.();
  }
  return out;
}

function order(s: Simulation, vehicle: Entity, owner: number, target: Entity): void {
  s.enqueue(
    playerCommand(owner, { kind: 'attackWithVehicle', vehicle, target: { kind: 'entity', entity: target } }),
  );
}

describe('catapult stances and scans', () => {
  it('holding, fires at an enemy house inside its band and never at one beyond it', () => {
    const s = sim(grass(40, 10));
    const catapult = catapultAt(s, 6, 8, P1);
    const near = houseAt(s, 22, 8, P2, TOUGH_HOUSE); // 16 map points east: inside 8..24
    houseAt(s, 60, 8, P2); // 54 map points: beyond the band
    const hits = collect(s, SHOT_TICKS, ['projectileHit']);
    expect(hits.length).toBeGreaterThan(0);
    expect(new Set(hits.map((ev) => (ev.kind === 'projectileHit' ? ev.target : -1)))).toEqual(
      new Set([near]),
    );
    // Every stone lands the bare column, whatever the commander's experience.
    expect(TOUGH_HOUSE - s.world.get(near, Health).hitpoints).toBe(hits.length * CATAPULT_VS_HOUSE);
    expect(s.world.get(catapult, Vehicle).task).toBe('attacks');
    expect(s.world.has(catapult, VehicleDrive)).toBe(false);
  });

  it('lands the bare column though the commander wears a strength amulet', () => {
    const s = sim(grass(40, 10));
    const catapult = catapultAt(s, 6, 8, P1);
    const commander = vehicleCommander(s.world.get(catapult, Vehicle));
    if (commander === null) throw new Error('no commander');
    s.world.add(commander, Equipment, {
      boots: null,
      tool: null,
      weapon: null,
      armor: null,
      misc: [{ goodType: AMULET_STRENGTH, degreeOfUse: fx.fromInt(0) }, null, null, null],
    });
    const near = houseAt(s, 22, 8, P2, TOUGH_HOUSE);
    const hits = collect(s, SHOT_TICKS, ['projectileHit']);
    expect(hits.length).toBeGreaterThan(0);
    expect(TOUGH_HOUSE - s.world.get(near, Health).hitpoints).toBe(hits.length * CATAPULT_VS_HOUSE);
  });

  it('holding, ignores a house too close for the band and stays put', () => {
    const s = sim(grass(20, 10));
    const catapult = catapultAt(s, 6, 8, P1);
    houseAt(s, 10, 8, P2); // 4 map points: under the near reach
    const hits = collect(s, SHOT_TICKS, ['projectileHit', 'projectileLaunched']);
    expect(hits).toEqual([]);
    expect(s.world.get(catapult, Vehicle).attack).toBeNull();
    expect(s.world.has(catapult, VehicleDrive)).toBe(false);
  });

  it('in the attack stance, backs off from a house that stands inside the near reach and then fires', () => {
    const s = sim(grass(30, 12));
    const catapult = catapultAt(s, 8, 8, P1);
    const house = houseAt(s, 12, 8, P2); // 4 map points: the catapult must open the distance
    s.enqueue(playerCommand(P1, { kind: 'setVehicleStance', vehicle: catapult, stance: 'attack' }));
    s.run(3);
    expect(s.world.has(catapult, VehicleDrive)).toBe(true);
    const hits = collect(s, 400, ['projectileHit']);
    expect(hits.some((ev) => ev.kind === 'projectileHit' && ev.target === house)).toBe(true);
  });

  it('takes its mark in the band by rank: headquarters, archer, swordsman, house, the nearer one or not', () => {
    // Each case: a nearer enemy 10 map points east and a farther one of a better rank 20 points east.
    const cases: { near: (s: Simulation) => Entity; far: (s: Simulation) => Entity }[] = [
      {
        near: (s) => fighterAt(s, 16, 8, P2, ARCHER),
        far: (s) => houseAt(s, 26, 8, P2, 10_000, HEADQUARTERS),
      },
      { near: (s) => fighterAt(s, 16, 8, P2), far: (s) => fighterAt(s, 26, 8, P2, ARCHER) },
      { near: (s) => houseAt(s, 16, 8, P2), far: (s) => fighterAt(s, 26, 8, P2) },
    ];
    for (const { near, far } of cases) {
      const s = sim(grass(40, 12));
      const catapult = catapultAt(s, 6, 8, P1);
      near(s);
      const mark = far(s);
      s.run(2);
      expect(s.world.get(catapult, Vehicle).attack?.target).toEqual({ kind: 'entity', entity: mark });
    }
  });

  it('shoots what its band reaches rather than backing off from an enemy at its side', () => {
    const s = sim(grass(40, 12));
    const catapult = catapultAt(s, 8, 8, P1);
    toughen(s, catapult);
    s.enqueue(playerCommand(P1, { kind: 'setVehicleStance', vehicle: catapult, stance: 'attack' }));
    fighterAt(s, 11, 8, P2); // 3 map points: inside the near reach
    const house = houseAt(s, 24, 8, P2, TOUGH_HOUSE); // 16 map points: inside the band
    let drove = false;
    const launched = collect(s, SHOT_TICKS, ['projectileLaunched'], () => {
      drove ||= s.world.has(catapult, VehicleDrive);
    });
    expect(drove).toBe(false);
    expect(launched.length).toBeGreaterThan(0);
    expect(launched.every((ev) => ev.kind === 'projectileLaunched' && ev.target === house)).toBe(true);
  });

  it('outside hold, drives up to a military target just past its band before a lesser one inside it', () => {
    const s = sim(grass(40, 12));
    const catapult = catapultAt(s, 6, 8, P1);
    s.enqueue(playerCommand(P1, { kind: 'setVehicleStance', vehicle: catapult, stance: 'attack' }));
    houseAt(s, 16, 8, P2, TOUGH_HOUSE); // 10 map points: a plain house inside the band
    const past = CATAPULT_MAX_RANGE + VEHICLE_PRIORITY_REACH_POINTS;
    const hq = houseAt(s, 6 + past, 8, P2, TOUGH_HOUSE, HEADQUARTERS);
    let drove = false;
    const hits = collect(s, 400, ['projectileHit'], () => {
      drove ||= s.world.has(catapult, VehicleDrive);
    });
    expect(drove).toBe(true);
    expect(hits.length).toBeGreaterThan(0);
    expect(hits.every((ev) => ev.kind === 'projectileHit' && ev.target === hq)).toBe(true);
  });

  it('outside hold, drives up to archers past its band before the swordsmen inside it', () => {
    const s = sim(grass(60, 12));
    const catapult = catapultAt(s, 6, 8, P1);
    toughen(s, catapult);
    s.enqueue(playerCommand(P1, { kind: 'setVehicleStance', vehicle: catapult, stance: 'attack' }));
    const swordsman = fighterAt(s, 22, 8, P2); // 16 map points: inside the band
    s.world.mut(swordsman, Stance).mode = MILITARY_MODE.IGNORE;
    const archer = fighterAt(s, 6 + CATAPULT_MAX_RANGE + VEHICLE_PRIORITY_REACH_POINTS, 8, P2, ARCHER);
    s.world.mut(archer, Stance).mode = MILITARY_MODE.IGNORE;
    s.run(2);
    expect(s.world.get(catapult, Vehicle).attack?.target).toEqual({ kind: 'entity', entity: archer });
    expect(s.world.has(catapult, VehicleDrive)).toBe(true);
  });

  it('shoots an archer inside its band before driving up to a military target past it', () => {
    const s = sim(grass(60, 12));
    const catapult = catapultAt(s, 6, 8, P1);
    s.enqueue(playerCommand(P1, { kind: 'setVehicleStance', vehicle: catapult, stance: 'attack' }));
    const archer = fighterAt(s, 22, 8, P2, ARCHER); // 16 map points: inside the band
    s.world.mut(archer, Stance).mode = MILITARY_MODE.IGNORE;
    houseAt(s, 6 + CATAPULT_MAX_RANGE + VEHICLE_PRIORITY_REACH_POINTS, 8, P2, TOUGH_HOUSE, HEADQUARTERS);
    let drove = false;
    collect(s, SHOT_TICKS, [], () => {
      drove ||= s.world.has(catapult, VehicleDrive);
    });
    expect(drove).toBe(false);
    expect(s.world.get(catapult, Vehicle).attack?.target).toEqual({ kind: 'entity', entity: archer });
  });

  it('keeps the military target past its band it holds over another one as far', () => {
    const s = sim(grass(40, 12));
    const at = 40;
    const past = CATAPULT_MAX_RANGE + VEHICLE_PRIORITY_REACH_POINTS;
    houseAt(s, at - past, 8, P2, TOUGH_HOUSE, HEADQUARTERS); // the lower id, which a tie between finds favours
    const held = houseAt(s, at + past, 8, P2, TOUGH_HOUSE, HEADQUARTERS);
    const catapult = catapultAt(s, at, 8, P1);
    const vehicle = s.world.mut(catapult, Vehicle);
    vehicle.stance = 'attack';
    vehicle.attack = { target: { kind: 'entity', entity: held }, ordered: false };
    collect(s, SHOT_TICKS, []);
    expect(s.world.get(catapult, Vehicle).attack?.target).toEqual({ kind: 'entity', entity: held });
  });

  it('defending, takes a military target past its band only within its scan of the guard position', () => {
    const s = sim(grass(40, 12));
    const catapult = catapultAt(s, 16, 8, P1);
    s.enqueue(playerCommand(P1, { kind: 'setVehicleStance', vehicle: catapult, stance: 'defence' }));
    s.run(1);
    // The guard position 14 map points behind it, where a chase that moved it out left it.
    s.world.mut(catapult, Vehicle).guard = { hx: 2, hy: 8 };
    const past = CATAPULT_MAX_RANGE + VEHICLE_PRIORITY_REACH_POINTS;
    houseAt(s, 16 + past, 8, P2, TOUGH_HOUSE, HEADQUARTERS); // past its band, beyond the scan of its guard
    let drove = false;
    collect(s, SHOT_TICKS, [], () => {
      drove ||= s.world.has(catapult, VehicleDrive);
    });
    expect(drove).toBe(false);
    expect(s.world.get(catapult, Vehicle).attack).toBeNull();
  });

  it('judges a house by its nearest wall: one reaching inside the near reach is not in its band', () => {
    const s = sim(grass(40, 12));
    const catapult = catapultAt(s, 24, 8, P1);
    s.enqueue(playerCommand(P1, { kind: 'setVehicleStance', vehicle: catapult, stance: 'attack' }));
    houseAt(s, 29, 8, P2, TOUGH_HOUSE, LONG_TOWER); // walls 5..12 map points east
    const archer = fighterAt(s, 9, 8, P2, ARCHER); // 15 map points west
    let drove = false;
    const launched = collect(s, SHOT_TICKS, ['projectileLaunched'], () => {
      drove ||= s.world.has(catapult, VehicleDrive);
    });
    const commander = vehicleCommander(s.world.get(catapult, Vehicle));
    const stones = launched.filter((ev) => ev.kind === 'projectileLaunched' && ev.shooter === commander);
    expect(drove).toBe(false);
    expect(stones.length).toBeGreaterThan(0);
    expect(stones.every((ev) => ev.kind === 'projectileLaunched' && ev.target === archer)).toBe(true);
  });

  it('with nothing in its band backs off from a lone enemy at its side, and stands once a second joins', () => {
    const s = sim(grass(40, 12));
    const catapult = catapultAt(s, 20, 8, P1);
    toughen(s, catapult);
    s.enqueue(playerCommand(P1, { kind: 'setVehicleStance', vehicle: catapult, stance: 'attack' }));
    fighterAt(s, 23, 8, P2);
    s.run(3);
    expect(s.world.has(catapult, VehicleDrive)).toBe(true);
    const at = anchorOf(s, catapult);
    fighterAt(s, at.hx - 2, at.hy, P2);
    s.run(SHOT_TICKS); // the leg under way ends
    const stood = anchorOf(s, catapult);
    expect(hexDistanceBetween(stood.hx, stood.hy, at.hx, at.hy)).toBeLessThanOrEqual(LEG_MAX_POINTS);
    s.run(SHOT_TICKS);
    expect(s.world.has(catapult, VehicleDrive)).toBe(false);
    expect(s.world.get(catapult, Vehicle).attack).toBeNull();
    expect(anchorOf(s, catapult)).toEqual(stood);
  });

  it('lets one of two touching catapults fire: the other drives apart first, holding or not', () => {
    for (const stance of ['hold', 'attack'] as const) {
      const s = sim(grass(40, 12));
      const first = catapultAt(s, 6, 8, P1);
      const second = catapultAt(s, 6, 8, P1);
      houseAt(s, 22, 8, P2, TOUGH_HOUSE); // 16 map points east: inside 8..24
      for (const vehicle of [first, second]) {
        s.enqueue(playerCommand(P1, { kind: 'setVehicleStance', vehicle, stance }));
      }
      const shooters = new Set<Entity>();
      const drove = new Set<Entity>();
      const refused = collect(s, 400, ['vehicleMoveRefused'], () => {
        for (const v of [first, second]) if (s.world.has(v, VehicleDrive)) drove.add(v);
        const a = anchorOf(s, first);
        const b = anchorOf(s, second);
        // Two discs of this radius share no cell past this distance: the bodies do not touch.
        const touching = hexDistanceBetween(a.hx, a.hy, b.hx, b.hy) <= 2 * CATAPULT_LOGIC_SIZE;
        const firing = [first, second].filter((v) => s.world.get(v, Vehicle).attackClipStart !== null);
        if (touching) expect(firing.length).toBeLessThan(2);
        for (const ev of s.events.current()) if (ev.kind === 'projectileLaunched') shooters.add(ev.shooter);
      });
      expect(drove.size).toBe(1); // one keeps the spot and fires from it
      expect(shooters.size).toBe(2);
      expect(refused).toEqual([]); // the other leaves for a spot of its own, so its drive is not turned back
    }
  });

  it('fires beside a catapult nobody crews: an idle hull takes no spot', () => {
    const s = sim(grass(40, 12));
    const hull = createVehicle(s.world, ctxOf(s), {
      vehicleType: CATAPULT,
      x: 7,
      y: 9,
      tribe: VIKING,
      owner: P1,
    });
    expect(hull).not.toBeNull();
    const catapult = catapultAt(s, 6, 8, P1);
    houseAt(s, 22, 8, P2, TOUGH_HOUSE);
    let drove = false;
    const launched = collect(s, 2 * VEHICLE_ATTACK_CLIP_TICKS, ['projectileLaunched'], () => {
      drove ||= s.world.has(catapult, VehicleDrive);
    });
    expect(drove).toBe(false);
    expect(launched.length).toBeGreaterThanOrEqual(2);
  });

  it('keeps firing from its spot when another catapult drives into it', () => {
    const s = sim(grass(40, 12));
    const newcomer = catapultAt(s, 6, 16, P1); // the lower entity, which a tie between idle ones favours
    const firing = catapultAt(s, 6, 8, P1);
    const house = houseAt(s, 22, 8, P2, TOUGH_HOUSE);
    for (const vehicle of [newcomer, firing]) {
      s.enqueue(playerCommand(P1, { kind: 'setVehicleStance', vehicle, stance: 'hold' }));
    }
    s.run(SHOT_TICKS);
    s.enqueue(playerCommand(P1, { kind: 'moveVehicle', vehicle: newcomer, x: 7, y: 9 }));
    let moved = false;
    const launched = collect(s, 6 * VEHICLE_ATTACK_CLIP_TICKS, ['projectileLaunched'], () => {
      moved ||= s.world.has(firing, VehicleDrive);
    });
    expect(moved).toBe(false);
    const commander = vehicleCommander(s.world.get(firing, Vehicle));
    const own = launched.filter((ev) => ev.kind === 'projectileLaunched' && ev.shooter === commander);
    expect(own.length).toBeGreaterThanOrEqual(5); // no clip skipped while the other stood in its disc
    expect(own.every((ev) => ev.kind === 'projectileLaunched' && ev.target === house)).toBe(true);
    // The newcomer left its disc and fires from a spot of its own.
    expect(launched.length).toBeGreaterThan(own.length);
  });

  it('fires the shot at the clip event tick and repeats on the clip cadence', () => {
    const s = sim(grass(40, 10));
    catapultAt(s, 6, 8, P1);
    houseAt(s, 22, 8, P2, TOUGH_HOUSE);
    const launchTicks: number[] = [];
    for (let i = 0; i < 3 * VEHICLE_ATTACK_CLIP_TICKS + 10; i++) {
      s.step();
      for (const ev of s.events.current()) if (ev.kind === 'projectileLaunched') launchTicks.push(s.tick);
    }
    expect(launchTicks.length).toBeGreaterThanOrEqual(3);
    // The scan acquires on tick 1 and the clip starts there; its event frame fires `frame + 1` ticks later.
    expect(launchTicks[0]).toBe(1 + SHOT_FRAME + 1);
    expect((launchTicks[1] ?? 0) - (launchTicks[0] ?? 0)).toBe(VEHICLE_ATTACK_CLIP_TICKS);
  });
});

describe('an ordered target', () => {
  const MAP_CELL_ROWS = 20;
  const WALL_COLUMN = 20;
  const ROW = 20;

  /** A grass map split by the owner's own wall: a palisade segment on every node of one column. */
  function walledOff(owner: number): Simulation {
    const s = sim(grass(40, MAP_CELL_ROWS, true));
    for (let hy = 0; hy < 2 * MAP_CELL_ROWS; hy++) {
      s.enqueueSetup({
        kind: 'placePalisade',
        gfxIndex: WALL_TYPE,
        x: WALL_COLUMN,
        y: hy,
        tribe: VIKING,
        owner,
      });
    }
    s.step();
    return s;
  }

  function orderGround(s: Simulation, vehicle: Entity, hx: number): void {
    s.enqueue(
      playerCommand(P1, { kind: 'attackWithVehicle', vehicle, target: { kind: 'ground', hx, hy: ROW } }),
    );
  }

  /** Where each stone loosed over `ticks` bursts, and the anchor it was loosed from. */
  function shots(s: Simulation, vehicle: Entity, ticks: number): { from: HalfCellNode; at: HalfCellNode }[] {
    const out: { from: HalfCellNode; at: HalfCellNode }[] = [];
    let from: HalfCellNode | null = null;
    for (let i = 0; i < ticks; i++) {
      s.step();
      for (const ev of s.events.current()) {
        if (ev.kind === 'projectileLaunched') from = anchorOf(s, vehicle);
        if (ev.kind === 'groundBurst' && from !== null) out.push({ from, at: ev.at });
      }
    }
    return out;
  }

  it('holding, closes on a spot beyond its far reach on its side of its own wall and shoots over it', () => {
    const s = walledOff(P1);
    const catapult = catapultAt(s, 12, ROW, P1);
    const target = 40; // 28 map points east, past the wall: beyond the far reach of 24
    orderGround(s, catapult, target);
    s.run(3);
    expect(s.world.has(catapult, VehicleDrive)).toBe(true);
    const fired = shots(s, catapult, 1200);
    expect(fired.length).toBeGreaterThan(0);
    for (const { from, at } of fired) {
      expect(from.hx).toBeLessThan(WALL_COLUMN);
      expect(at).toEqual({ hx: target, hy: ROW });
    }
    expect(s.world.get(catapult, Vehicle).stance).toBe('hold');
  });

  it('holding, backs off from a spot inside its near reach and then fires at it', () => {
    const s = walledOff(P1);
    const catapult = catapultAt(s, 12, ROW, P1);
    const target = 14; // 2 map points: under the near reach of 8
    orderGround(s, catapult, target);
    s.run(3);
    expect(s.world.has(catapult, VehicleDrive)).toBe(true);
    const fired = shots(s, catapult, 1200);
    expect(fired.length).toBeGreaterThan(0);
    for (const { from, at } of fired) {
      expect(hexDistanceBetween(from.hx, from.hy, target, ROW)).toBeGreaterThanOrEqual(CATAPULT_MIN_RANGE);
      expect(at).toEqual({ hx: target, hy: ROW });
    }
  });

  it("never lands a novice's stray stone past the catapult's far reach", () => {
    const s = sim(grass(40, MAP_CELL_ROWS));
    const catapult = catapultAt(s, 12, ROW, P1, 0);
    const target = 12 + CATAPULT_MAX_RANGE;
    orderGround(s, catapult, target);
    const fired = shots(s, catapult, 40 * VEHICLE_ATTACK_CLIP_TICKS);
    expect(fired.some(({ at }) => at.hx !== target || at.hy !== ROW)).toBe(true);
    for (const { from, at } of fired) {
      expect(from).toEqual({ hx: 12, hy: ROW });
      expect(hexDistanceBetween(from.hx, from.hy, at.hx, at.hy)).toBeLessThanOrEqual(CATAPULT_MAX_RANGE);
    }
  });

  it("may land a novice's stray stone past a spot aimed at inside its far reach", () => {
    const s = sim(grass(40, MAP_CELL_ROWS));
    const catapult = catapultAt(s, 12, ROW, P1, 0);
    const aimed = (CATAPULT_MIN_RANGE + CATAPULT_MAX_RANGE) / 2;
    orderGround(s, catapult, 12 + aimed);
    const fired = shots(s, catapult, 40 * VEHICLE_ATTACK_CLIP_TICKS);
    const landed = fired.map(({ from, at }) => hexDistanceBetween(from.hx, from.hy, at.hx, at.hy));
    expect(Math.max(...landed)).toBeGreaterThan(aimed);
  });

  it('defending, chases an ordered house past the leash its scan keeps to', () => {
    const s = sim(grass(60, 12));
    const catapult = catapultAt(s, 8, 8, P1);
    const house = houseAt(s, 110, 8, P2, TOUGH_HOUSE); // its firing nodes lie past the 60-point leash
    s.enqueue(playerCommand(P1, { kind: 'setVehicleStance', vehicle: catapult, stance: 'defence' }));
    s.step();
    order(s, catapult, P1, house);
    const hits = collect(s, 3000, ['projectileHit']);
    expect(hits.some((ev) => ev.kind === 'projectileHit' && ev.target === house)).toBe(true);
    // The chase leaves the guard position behind, as every chase does.
    expect(s.world.get(catapult, Vehicle).guard).toEqual({ hx: 8, hy: 8 });
  });
});

describe('the stone explores where it comes down', () => {
  afterEach(() => vi.restoreAllMocks());

  it("explores around the stone's landing for the catapult's owner as it is loosed", () => {
    const s = sim(grass(40, 10));
    s.enqueueSetup({ kind: 'setFogMode', mode: FOG_MODE.CLASSIC });
    catapultAt(s, 6, 8, P1);
    houseAt(s, 22, 8, P2, TOUGH_HOUSE);
    const looks = vi.spyOn(FogState.prototype, 'stampSight');
    let launched: { hx: number; hy: number } | null = null;
    for (let i = 0; i < VEHICLE_ATTACK_CLIP_TICKS + 10 && launched === null; i++) {
      s.step();
      for (const ev of s.events.current()) {
        if (ev.kind !== 'projectileLaunched') continue;
        const at = s.world.get(ev.projectile, Projectile);
        launched = nodeOfPosition(at.aimX, at.aimY);
      }
    }
    if (launched === null) throw new Error('the catapult never fired');
    const stones = looks.mock.calls.filter(([, , , radius]) => radius === SIEGE_SHOT_SIGHT_NODES);
    expect(stones).toEqual([[P1, launched.hx >> 1, launched.hy >> 1, SIEGE_SHOT_SIGHT_NODES]]);
  });
});

describe('the guard position', () => {
  const DRIVE_TICKS = 1000;

  function anchorOf(s: Simulation, e: Entity): { hx: number; hy: number } {
    const at = s.vehicleView(e)?.at;
    if (at === null || at === undefined) throw new Error('vehicle off the map');
    return at;
  }

  /** Step until the drive stands between two legs, route left, east of `pastHx`: the moment a stop
   *  ends it at once, with no leg under way to finish. */
  function stepToLegEnd(s: Simulation, vehicle: Entity, pastHx: number): void {
    for (let i = 0; i < DRIVE_TICKS; i++) {
      s.step();
      const drive = s.world.tryGet(vehicle, VehicleDrive);
      if (drive?.from === null && routeAhead(s, vehicle).length > 0 && anchorOf(s, vehicle).hx > pastHx)
        return;
    }
    throw new Error('the drive never stood between legs');
  }

  it('moves to where a goto stopped between two legs, so a holding catapult fires from there', () => {
    const s = sim(grass(40, 12));
    const catapult = catapultAt(s, 4, 8, P1);
    s.enqueue(playerCommand(P1, { kind: 'moveVehicle', vehicle: catapult, x: 60, y: 8 }));
    stepToLegEnd(s, catapult, 4 + CATAPULT_MAX_RANGE - CATAPULT_MIN_RANGE);
    s.enqueue(playerCommand(P1, { kind: 'stopVehicle', vehicle: catapult }));
    s.step();
    expect(s.world.has(catapult, VehicleDrive)).toBe(false);
    const here = anchorOf(s, catapult);
    expect(s.world.get(catapult, Vehicle).guard).toEqual(here);
    // Inside the band from where it stopped, beyond it from where it started.
    const house = houseAt(s, here.hx + CATAPULT_MIN_RANGE, here.hy, P2, TOUGH_HOUSE);
    const hits = collect(s, SHOT_TICKS, ['projectileHit']);
    expect(hits.some((ev) => ev.kind === 'projectileHit' && ev.target === house)).toBe(true);
  });

  it('moves to where a goto gave up on a route that closed under it', () => {
    const s = sim(strait(40, 12, 16, 32));
    const cart = createVehicle(s.world, ctxOf(s), {
      vehicleType: HANDCART,
      x: 4,
      y: 8,
      tribe: VIKING,
      owner: P1,
    });
    if (cart === null) throw new Error('handcart type missing');
    const driver = fighterAt(s, 1, 8, P1);
    expect(seatPassenger(s.world, cart, driver)).toBe(true);
    boardRider(s.world, driver, cart);
    s.enqueue(playerCommand(P1, { kind: 'moveVehicle', vehicle: cart, x: 28, y: 8 }));
    stepToLegEnd(s, cart, 4);
    // A post closes the next node and the goal moves across the strait: no way leads on.
    const next = routeAhead(s, cart)[0];
    const drive = s.world.mut(cart, VehicleDrive);
    if (next === undefined) throw new Error('no next node');
    drive.goal = { hx: 70, hy: 8 };
    const post = s.world.create();
    s.world.add(post, Position, positionOfNode(next.hx, next.hy));
    stampResourceFootprintData(s.world, post, { walk: [{ dx: 0, dy: 0 }], build: [], work: [] });
    const refused = collect(s, 1, ['vehicleMoveRefused']);
    expect(refused.map((ev) => (ev.kind === 'vehicleMoveRefused' ? ev.reason : ''))).toEqual(['noPath']);
    expect(s.world.has(cart, VehicleDrive)).toBe(false);
    expect(s.world.get(cart, Vehicle).guard).toEqual(anchorOf(s, cart));
  });
});

describe('the clip and its target', () => {
  it('lets a clip end unfired when its mark leaves the map before the event tick', () => {
    const s = sim(grass(40, 10));
    const catapult = catapultAt(s, 6, 8, P1);
    const mark = fighterAt(s, 22, 8, P2);
    s.world.mut(mark, Stance).mode = MILITARY_MODE.IGNORE;
    s.run(1); // the scan acquires the mark and the clip starts
    expect(s.world.get(catapult, Vehicle).attackClipStart).toBe(1);
    s.world.destroy(mark);
    const launches = collect(s, 3, ['projectileLaunched']);
    expect(launches).toEqual([]);
    expect(s.world.get(catapult, Vehicle).attack).toBeNull();
    expect(s.world.get(catapult, Vehicle).task).toBe('none');
  });

  it('a goto supersedes the attack, and a crew stepping out lets the target go', () => {
    const s = sim(grass(40, 10));
    const catapult = catapultAt(s, 6, 8, P1);
    houseAt(s, 22, 8, P2, TOUGH_HOUSE);
    s.run(1);
    expect(s.world.get(catapult, Vehicle).attack).not.toBeNull();
    s.enqueue(playerCommand(P1, { kind: 'moveVehicle', vehicle: catapult, x: 6, y: 4 }));
    s.run(1);
    expect(s.world.get(catapult, Vehicle).attack).toBeNull();
    s.enqueue(playerCommand(P1, { kind: 'stopVehicle', vehicle: catapult }));
    s.run(40);
    expect(s.world.get(catapult, Vehicle).attack).not.toBeNull(); // re-acquired once idle
    s.enqueue(playerCommand(P1, { kind: 'unloadPeople', vehicle: catapult }));
    s.run(2);
    expect(s.world.get(catapult, Vehicle).attack).toBeNull();
  });

  it('holds an attack ordered while the commander still walks to the door, and fires once it is in', () => {
    const s = sim(grass(40, 10));
    const catapult = createVehicle(s.world, ctxOf(s), {
      vehicleType: CATAPULT,
      x: 6,
      y: 8,
      tribe: VIKING,
      owner: P1,
    });
    if (catapult === null) throw new Error('catapult');
    const commander = fighterAt(s, 2, 8, P1);
    s.world.mut(commander, Stance).mode = MILITARY_MODE.IGNORE;
    s.world.mut(commander, SettlerProgress).experience.set(FIGHT_EXPERIENCE_TYPE.CATAPULT, MASTER_SKILL);
    s.enqueue(playerCommand(P1, { kind: 'attachToVehicle', entity: commander, vehicle: catapult }));
    s.run(1);
    const house = houseAt(s, 22, 8, P2, TOUGH_HOUSE);
    order(s, catapult, P1, house);
    s.run(1);
    // Seated but outside: the order waits on the boarding instead of being dropped by the combat pass.
    expect(s.world.get(catapult, Vehicle).task).toBe('waitsForHuman');
    expect(s.world.get(catapult, Vehicle).attack).toMatchObject({
      ordered: true,
      target: { kind: 'entity', entity: house },
    });
    const launches = collect(s, SHOT_TICKS * 2, ['projectileLaunched']);
    expect(launches.length).toBeGreaterThan(0);
    expect(s.world.get(catapult, Vehicle).attack).toMatchObject({ ordered: true });
  });

  it('refuses an attack order on an uncommanded catapult with the no-commander note', () => {
    const s = sim(grass(40, 10));
    const catapult = createVehicle(s.world, ctxOf(s), {
      vehicleType: CATAPULT,
      x: 6,
      y: 8,
      tribe: VIKING,
      owner: P1,
    });
    if (catapult === null) throw new Error('catapult');
    order(s, catapult, P1, houseAt(s, 22, 8, P2));
    const refused = collect(s, 1, ['vehicleMoveRefused']);
    expect(refused.map((ev) => (ev.kind === 'vehicleMoveRefused' ? ev.reason : ''))).toEqual(['noCommander']);
  });

  it('takes up a Shift-queued house once the ordered one is gone', () => {
    const s = sim(grass(40, 10));
    const catapult = catapultAt(s, 6, 8, P1);
    const first = houseAt(s, 22, 8, P2, TOUGH_HOUSE);
    const second = houseAt(s, 26, 8, P2, TOUGH_HOUSE);
    order(s, catapult, P1, first);
    s.enqueue(
      playerCommand(P1, {
        kind: 'attackWithVehicle',
        vehicle: catapult,
        target: { kind: 'entity', entity: second },
        queued: true,
      }),
    );
    s.step();
    expect(s.world.get(catapult, Vehicle).attack?.target).toEqual({ kind: 'entity', entity: first });
    expect(s.world.get(catapult, VehicleOrderQueue).orders).toHaveLength(1);
    s.world.destroy(first);
    for (let i = 0; i < SHOT_TICKS && s.world.has(catapult, VehicleOrderQueue); i++) s.step();
    expect(s.world.get(catapult, Vehicle).attack?.target).toEqual({ kind: 'entity', entity: second });
  });

  it('queues a Shift group strike per catapult with its own target, so the queues save and restore', () => {
    const s = sim(grass(40, 10));
    const catapults = [catapultAt(s, 6, 6, P1), catapultAt(s, 6, 10, P1)];
    const first = houseAt(s, 22, 8, P2, TOUGH_HOUSE);
    const second = houseAt(s, 26, 8, P2, TOUGH_HOUSE);
    for (const catapult of catapults) order(s, catapult, P1, first);
    s.enqueue(
      playerCommand(P1, {
        kind: 'attackWithVehicleGroup',
        members: catapults.map((entity) => ({ entity })),
        target: { kind: 'entity', entity: second },
        queued: true,
      }),
    );
    s.step();
    const [a, b] = catapults.map((catapult) => s.world.get(catapult, VehicleOrderQueue).orders[0]);
    expect(a).toMatchObject({ kind: 'attackWithVehicle', target: { kind: 'entity', entity: second } });
    expect(b).toMatchObject({ kind: 'attackWithVehicle', target: { kind: 'entity', entity: second } });
    const restored = restoreSimulation(parseSaveGame(JSON.parse(serializeSaveGame(exportSaveGame(s)))), {
      content: siegeContent(),
      map: grass(40, 10),
    });
    expect(restored.hashState()).toBe(s.hashState());
  });

  it('stops on its next node where a defending chase lost its mark, and keeps the guard it left', () => {
    const s = sim(grass(40, 12));
    const catapult = catapultAt(s, 8, 8, P1);
    // Beyond the far reach, inside the defence scan: the catapult drives to close on it.
    const house = houseAt(s, 8 + CATAPULT_MAX_RANGE + 12, 8, P2, TOUGH_HOUSE);
    s.enqueue(playerCommand(P1, { kind: 'setVehicleStance', vehicle: catapult, stance: 'defence' }));
    for (let i = 0; i < SHOT_TICKS && anchorOf(s, catapult).hx < 12; i++) s.step();
    expect(s.world.has(catapult, VehicleDrive)).toBe(true);
    const lostAt = anchorOf(s, catapult);
    s.world.destroy(house);
    s.run(SHOT_TICKS);
    expect(s.world.has(catapult, VehicleDrive)).toBe(false);
    expect(s.world.get(catapult, Vehicle).attack).toBeNull();
    // At most the leg under way.
    const stood = anchorOf(s, catapult);
    expect(hexDistanceBetween(lostAt.hx, lostAt.hy, stood.hx, stood.hy)).toBeLessThanOrEqual(LEG_MAX_POINTS);
    expect(s.world.get(catapult, Vehicle).guard).toEqual({ hx: 8, hy: 8 });
  });

  it('in the defence stance, chases within the leash and keeps its target while the drive runs', () => {
    const s = sim(grass(40, 12));
    const catapult = catapultAt(s, 8, 8, P1);
    const house = houseAt(s, 12, 8, P2, TOUGH_HOUSE); // inside the near reach: the defence backs off
    s.enqueue(playerCommand(P1, { kind: 'setVehicleStance', vehicle: catapult, stance: 'defence' }));
    s.run(3);
    expect(s.world.has(catapult, VehicleDrive)).toBe(true);
    // The drive's ticks keep the held target as it is: nothing rewrites the attack while it runs.
    const held = s.world.get(catapult, Vehicle).attack;
    s.run(8);
    expect(s.world.get(catapult, Vehicle).attack).toBe(held);
    const hits = collect(s, 400, ['projectileHit']);
    expect(hits.some((ev) => ev.kind === 'projectileHit' && ev.target === house)).toBe(true);
    expect(s.world.get(catapult, Vehicle).guard).toEqual({ hx: 8, hy: 8 });
  });

  it("strikes an enemy wall it is ordered at, as a soldier's ordered blow does", () => {
    const at = { hx: 22, hy: 8 };
    const s = sim(grass(40, 10, true));
    s.enqueueSetup({
      kind: 'placePalisade',
      gfxIndex: WALL_TYPE,
      x: at.hx,
      y: at.hy,
      tribe: VIKING,
      owner: P2,
    });
    s.step();
    const [wall] = s.world.query(Palisade);
    if (wall === undefined) throw new Error('no wall stood up');
    const catapult = catapultAt(s, 6, 8, P1);
    order(s, catapult, P1, wall);
    s.step();
    expect(s.world.get(catapult, Vehicle).attack?.target).toEqual({ kind: 'entity', entity: wall });
    collect(s, VEHICLE_ATTACK_CLIP_TICKS + VEHICLE_SHOT_SETTLE_TICKS, ['projectileHit']);
    expect(s.world.get(wall, Health).hitpoints).toBe(WALL_HITPOINTS - CATAPULT_VS_HOUSE);
  });

  it('survives a save round trip with a live attack, a worn wall and a stone in flight', () => {
    const wall = { hx: 22, hy: 8 };
    const run = (): Simulation => {
      const s = sim(grass(40, 10, true), 5);
      s.enqueueSetup({
        kind: 'placePalisade',
        gfxIndex: WALL_TYPE,
        x: wall.hx,
        y: wall.hy,
        tribe: VIKING,
        owner: P2,
      });
      s.step();
      const catapult = catapultAt(s, 6, 8, P1, 0);
      s.enqueue(
        playerCommand(P1, {
          kind: 'attackWithVehicle',
          vehicle: catapult,
          target: { kind: 'ground', ...wall },
        }),
      );
      s.run(VEHICLE_ATTACK_CLIP_TICKS + 2); // one stone landed, the next just loosed
      return s;
    };
    const s = run();
    const restored = restoreSimulation(parseSaveGame(JSON.parse(serializeSaveGame(exportSaveGame(s)))), {
      content: siegeContent(),
      map: grass(40, 10, true),
    });
    expect(restored.hashState()).toBe(s.hashState());
    s.run(100);
    restored.run(100);
    expect(restored.hashState()).toBe(s.hashState());
  });
});

describe('a running clip', () => {
  const SECOND_HOUSE = { hx: 26, hy: 8 };
  /** The tick the first stone leaves for a house already in the band: tick 1 starts the clip. */
  const FIRST_SHOT_TICK = 1 + SHOT_FRAME + 1;

  /** The ticks a stone left on over `ticks` steps; `beat` sends orders before each step. */
  function launchTicks(s: Simulation, ticks: number, beat: () => void): number[] {
    const launched: number[] = [];
    for (let i = 0; i < ticks; i++) {
      beat();
      s.step();
      for (const ev of s.events.current()) if (ev.kind === 'projectileLaunched') launched.push(s.tick);
    }
    return launched;
  }

  /** A catapult firing from tick 1 keeps its stones one clip apart whatever `beat` orders meanwhile. */
  function expectCadenceThrough(s: Simulation, beat: () => void): void {
    const launched = launchTicks(s, 2 * VEHICLE_ATTACK_CLIP_TICKS, beat);
    expect(launched).toEqual([FIRST_SHOT_TICK, FIRST_SHOT_TICK + VEHICLE_ATTACK_CLIP_TICKS]);
  }

  it('plays on through the same order repeated every tick', () => {
    const s = sim(grass(40, 10));
    const catapult = catapultAt(s, 6, 8, P1);
    const house = houseAt(s, 22, 8, P2, TOUGH_HOUSE);
    expectCadenceThrough(s, () => order(s, catapult, P1, house));
  });

  it('plays on through the same ordered spot repeated every tick', () => {
    const s = sim(grass(40, 10));
    const catapult = catapultAt(s, 6, 8, P1);
    const target = { kind: 'ground', hx: 22, hy: 8 } as const;
    expectCadenceThrough(s, () =>
      s.enqueue(playerCommand(P1, { kind: 'attackWithVehicle', vehicle: catapult, target })),
    );
  });

  it('keeps its reload through a switch between two targets', () => {
    const s = sim(grass(40, 10));
    const catapult = catapultAt(s, 6, 8, P1);
    const first = houseAt(s, 22, 8, P2, TOUGH_HOUSE);
    const second = houseAt(s, SECOND_HOUSE.hx, SECOND_HOUSE.hy, P2, TOUGH_HOUSE);
    let beats = 0;
    expectCadenceThrough(s, () => order(s, catapult, P1, beats++ % 2 === 0 ? first : second));
  });

  it('keeps its reload and its animation through a stance change', () => {
    const s = sim(grass(40, 10));
    const catapult = catapultAt(s, 6, 8, P1);
    houseAt(s, 22, 8, P2, TOUGH_HOUSE);
    s.run(FIRST_SHOT_TICK + 1);
    const clip = s.world.get(catapult, Vehicle).attackClipStart;
    expect(clip).not.toBeNull();
    s.enqueue(playerCommand(P1, { kind: 'setVehicleStance', vehicle: catapult, stance: 'attack' }));
    s.step();
    expect(s.world.get(catapult, Vehicle)).toMatchObject({ attackClipStart: clip, task: 'attacks' });
    const launched = launchTicks(s, VEHICLE_ATTACK_CLIP_TICKS, () => {});
    expect(launched).toEqual([FIRST_SHOT_TICK + VEHICLE_ATTACK_CLIP_TICKS]);
  });

  it('is not skipped by a stop and a new order', () => {
    const s = sim(grass(40, 10));
    const catapult = catapultAt(s, 6, 8, P1);
    const house = houseAt(s, 22, 8, P2, TOUGH_HOUSE);
    s.run(FIRST_SHOT_TICK + 1);
    s.enqueue(playerCommand(P1, { kind: 'stopVehicle', vehicle: catapult }));
    order(s, catapult, P1, house);
    const launched = launchTicks(s, VEHICLE_ATTACK_CLIP_TICKS, () => {});
    expect(launched).toEqual([FIRST_SHOT_TICK + VEHICLE_ATTACK_CLIP_TICKS]);
  });

  it('is not skipped by a drive, which shows no attack clip', () => {
    const s = sim(grass(40, 10));
    const catapult = catapultAt(s, 6, 8, P1);
    const house = houseAt(s, 22, 8, P2, TOUGH_HOUSE);
    s.run(FIRST_SHOT_TICK + 1);
    s.enqueue(playerCommand(P1, { kind: 'setVehicleStance', vehicle: catapult, stance: 'attack' }));
    s.step();
    s.enqueue(playerCommand(P1, { kind: 'moveVehicle', vehicle: catapult, x: 8, y: 8 }));
    s.step();
    expect(s.world.has(catapult, VehicleDrive)).toBe(true);
    expect(s.world.get(catapult, Vehicle).task).toBe('none');
    order(s, catapult, P1, house);
    const launched = launchTicks(s, VEHICLE_ATTACK_CLIP_TICKS - 5, () => {});
    for (const tick of launched)
      expect(tick).toBeGreaterThanOrEqual(FIRST_SHOT_TICK + VEHICLE_ATTACK_CLIP_TICKS);
  });

  it('ends unfired when a goto comes before the shot', () => {
    const s = sim(grass(40, 10));
    const catapult = catapultAt(s, 6, 8, P1);
    houseAt(s, 22, 8, P2, TOUGH_HOUSE);
    s.run(1);
    expect(s.world.get(catapult, Vehicle).attackClipStart).toBe(1);
    s.enqueue(playerCommand(P1, { kind: 'moveVehicle', vehicle: catapult, x: 6, y: 4 }));
    expect(collect(s, FIRST_SHOT_TICK, ['projectileLaunched'])).toEqual([]);
    expect(s.world.get(catapult, Vehicle).attackClipStart).toBeNull();
  });

  it('plays out after its stone killed the mark, and only then takes the next one', () => {
    const s = sim(grass(40, 10));
    const catapult = catapultAt(s, 6, 8, P1);
    const mark = houseAt(s, 22, 8, P2, TOUGH_HOUSE);
    const next = houseAt(s, SECOND_HOUSE.hx, SECOND_HOUSE.hy, P2, TOUGH_HOUSE);
    s.run(FIRST_SHOT_TICK + 1);
    s.world.destroy(mark);
    const launched = launchTicks(s, VEHICLE_ATTACK_CLIP_TICKS, () => {});
    expect(launched).toEqual([FIRST_SHOT_TICK + VEHICLE_ATTACK_CLIP_TICKS]);
    expect(s.world.get(catapult, Vehicle).attack?.target).toEqual({ kind: 'entity', entity: next });
  });

  it('ends once the whole crew stepped out', () => {
    const s = sim(grass(40, 10));
    const catapult = catapultAt(s, 6, 8, P1);
    houseAt(s, 22, 8, P2, TOUGH_HOUSE);
    s.run(FIRST_SHOT_TICK + 1);
    s.enqueue(playerCommand(P1, { kind: 'unloadPeople', vehicle: catapult }));
    s.run(2);
    expect(s.world.get(catapult, Vehicle)).toMatchObject({ attackClipStart: null, task: 'none' });
  });

  it('does not loose its stone at a target switched past its reach before the shot', () => {
    const s = sim(grass(60, 10));
    const catapult = catapultAt(s, 6, 8, P1);
    houseAt(s, 22, 8, P2, TOUGH_HOUSE);
    const far = houseAt(s, 6 + CATAPULT_MAX_RANGE + 20, 8, P2, TOUGH_HOUSE);
    s.run(1);
    expect(s.world.get(catapult, Vehicle).attackClipStart).toBe(1);
    order(s, catapult, P1, far);
    const launched = launchTicks(s, 3, () => {});
    expect(launched).toEqual([]);
    expect(s.world.get(catapult, Vehicle).attackClipStart).toBeNull();
  });
});

describe('an order given on the way', () => {
  it('turns a goto toward the ordered target instead of finishing the drive first', () => {
    const s = sim(grass(60, 12));
    const catapult = catapultAt(s, 40, 8, P1);
    s.enqueue(playerCommand(P1, { kind: 'moveVehicle', vehicle: catapult, x: 110, y: 8 }));
    s.run(10);
    const house = houseAt(s, 4, 8, P2, TOUGH_HOUSE); // behind it, beyond its far reach
    order(s, catapult, P1, house);
    const hits = collect(s, 400, ['projectileHit']);
    expect(hits.length).toBeGreaterThan(0);
    expect(anchorOf(s, catapult).hx).toBeLessThanOrEqual(4 + CATAPULT_MAX_RANGE);
  });

  it('keeps its chase route through the same order repeated', () => {
    const s = sim(grass(60, 12));
    const catapult = catapultAt(s, 4, 8, P1);
    const house = houseAt(s, 80, 8, P2, TOUGH_HOUSE);
    order(s, catapult, P1, house);
    s.run(10);
    const route = routeAhead(s, catapult);
    expect(route.length).toBeGreaterThan(0);
    order(s, catapult, P1, house);
    s.step();
    expect(routeAhead(s, catapult).at(-1)).toEqual(route.at(-1));
  });

  it('tells the player when no firing node reaches the ordered target', () => {
    const s = sim(strait(40, 12, 16, 32));
    const catapult = catapultAt(s, 4, 8, P1);
    const house = houseAt(s, 66, 8, P2, TOUGH_HOUSE);
    order(s, catapult, P1, house);
    const refused = collect(s, 2, ['vehicleMoveRefused']);
    expect(refused.map((ev) => (ev.kind === 'vehicleMoveRefused' ? ev.reason : ''))).toEqual(['noPath']);
    expect(s.world.get(catapult, Vehicle).attack).toBeNull();
  });
});

describe('the attack-move march', () => {
  /** The march's goal, 58 map points east. */
  const GOAL = { hx: 62, hy: 8 };
  /** Within the scan from the start (34 map points), beyond it from the goal (52): only a march fights it. */
  const ROADSIDE_HOUSE = { hx: 24, hy: 22 };
  /** Under one stone's structure damage, so the first hit razes it. */
  const FRAIL_HOUSE = 3000;
  /** Beyond the scan from anywhere on a march from 44 to the goal along row 8. */
  const FAR_HOUSE = { hx: 2, hy: 22 };
  const MARCH_TICKS = 4000;

  function march(s: Simulation, catapult: Entity, attackMove: boolean): void {
    s.enqueue(playerCommand(P1, { kind: 'moveVehicle', vehicle: catapult, ...toXY(GOAL), attackMove }));
  }
  const toXY = (node: { hx: number; hy: number }) => ({ x: node.hx, y: node.hy });

  /** Step until the catapult stands on `goal` with nothing left to do, or the budget runs out. */
  function runToGoal(s: Simulation, catapult: Entity, goal: { hx: number; hy: number }): SimEvent[] {
    const events: SimEvent[] = [];
    for (let i = 0; i < MARCH_TICKS; i++) {
      s.step();
      events.push(...s.events.current());
      const state = s.world.get(catapult, Vehicle);
      const at = positionOfNode(goal.hx, goal.hy);
      const pos = s.world.get(catapult, Position);
      if (state.march === null && !s.world.has(catapult, VehicleDrive) && pos.x === at.x && pos.y === at.y)
        break;
    }
    return events;
  }

  it('stops to raze an enemy house it passes, then drives on and ends at the goal', () => {
    const s = sim(grass(40, 12));
    const catapult = catapultAt(s, 4, 8, P1); // holding: the march fights in the attack stance anyway
    const house = houseAt(s, ROADSIDE_HOUSE.hx, ROADSIDE_HOUSE.hy, P2, FRAIL_HOUSE);
    march(s, catapult, true);
    s.run(1);
    expect(s.world.get(catapult, Vehicle).march?.goal).toEqual(GOAL);
    const events = runToGoal(s, catapult, GOAL);
    expect(events.some((ev) => ev.kind === 'projectileHit' && ev.target === house)).toBe(true);
    const state = s.world.get(catapult, Vehicle);
    expect(state.march).toBeNull();
    expect(state.attack).toBeNull();
    expect(s.world.get(catapult, Position)).toEqual(positionOfNode(GOAL.hx, GOAL.hy));
  });

  it('stands while two enemies at its side press it with nothing in its band, and drives on once they fall', () => {
    const s = sim(grass(40, 12));
    const catapult = catapultAt(s, 4, 8, P1);
    toughen(s, catapult);
    const pressing = [fighterAt(s, 8, 8, P2), fighterAt(s, 8, 10, P2)];
    march(s, catapult, true);
    s.run(SHOT_TICKS);
    const stood = anchorOf(s, catapult);
    s.run(SHOT_TICKS);
    expect(s.world.has(catapult, VehicleDrive)).toBe(false);
    expect(anchorOf(s, catapult)).toEqual(stood);
    expect(hexDistanceBetween(stood.hx, stood.hy, 4, 8)).toBeLessThanOrEqual(LEG_MAX_POINTS);
    expect(s.world.get(catapult, Vehicle).march?.goal).toEqual(GOAL);
    for (const e of pressing) s.world.mut(e, Health).hitpoints = 0;
    runToGoal(s, catapult, GOAL);
    expect(s.world.get(catapult, Position)).toEqual(positionOfNode(GOAL.hx, GOAL.hy));
  });

  it('ordered mid-fight, fires on at its mark from where it stands, and marches once the mark falls', () => {
    const s = sim(grass(40, 12));
    const catapult = catapultAt(s, 4, 8, P1); // holding
    toughen(s, catapult);
    const house = houseAt(s, 20, 8, P2, TOUGH_HOUSE); // 16 map points: inside the band
    // 32 map points: past the band, but within the reach a started march rolls up to a shooter at.
    const archer = fighterAt(s, 36, 8, P2, ARCHER);
    s.world.mut(archer, Stance).mode = MILITARY_MODE.IGNORE;
    for (let i = 0; i < SHOT_TICKS && s.world.get(catapult, Vehicle).attackClipStart === null; i++) s.step();
    const stood = anchorOf(s, catapult);
    march(s, catapult, true);
    const hits = collect(s, 2 * SHOT_TICKS, ['projectileHit']);
    expect(anchorOf(s, catapult)).toEqual(stood);
    expect(s.world.has(catapult, VehicleDrive)).toBe(false);
    expect(hits.length).toBeGreaterThan(0);
    expect(hits.every((ev) => ev.kind === 'projectileHit' && ev.target === house)).toBe(true);
    s.world.mut(house, Health).hitpoints = 0;
    // Only the started march's attack stance takes the archer: holding, the catapult never looks past its band.
    const aimsAtArcher = () => {
      const target = s.world.get(catapult, Vehicle).attack?.target;
      return target?.kind === 'entity' && target.entity === archer;
    };
    for (let i = 0; i < SHOT_TICKS && !aimsAtArcher(); i++) s.step();
    expect(aimsAtArcher()).toBe(true);
    s.world.mut(archer, Health).hitpoints = 0;
    runToGoal(s, catapult, GOAL);
    expect(s.world.get(catapult, Position)).toEqual(positionOfNode(GOAL.hx, GOAL.hy));
  });

  it('ordered while it batters a map point, drives off at once', () => {
    const s = sim(grass(40, 12));
    const catapult = catapultAt(s, 4, 8, P1);
    const ground = { kind: 'ground', hx: 20, hy: 8 } as const;
    s.enqueue(playerCommand(P1, { kind: 'attackWithVehicle', vehicle: catapult, target: ground }));
    for (let i = 0; i < SHOT_TICKS && s.world.get(catapult, Vehicle).attackClipStart === null; i++) s.step();
    expect(s.world.get(catapult, Vehicle).attackClipStart).not.toBeNull();
    expect(s.world.has(catapult, VehicleDrive)).toBe(false);
    march(s, catapult, true);
    s.run(1);
    expect(s.world.get(catapult, Vehicle).attack).toBeNull();
    expect(s.world.has(catapult, VehicleDrive)).toBe(true);
  });

  it('ends beside a goal another catapult reached first, without the no-path note', () => {
    const s = sim(grass(40, 12));
    const first = catapultAt(s, 56, 8, P1);
    const second = catapultAt(s, 44, 8, P1);
    houseAt(s, FAR_HOUSE.hx, FAR_HOUSE.hy, P2, FRAIL_HOUSE); // out of every scan: keeps the pass awake
    march(s, first, true);
    march(s, second, true);
    s.run(1);
    expect(s.world.get(second, Vehicle).march?.goal).toEqual(GOAL);
    const events: SimEvent[] = [];
    for (let i = 0; i < MARCH_TICKS && s.world.get(second, Vehicle).march !== null; i++) {
      s.step();
      events.push(...s.events.current());
    }
    expect(events.filter((ev) => ev.kind === 'vehicleMoveRefused')).toEqual([]);
    expect(s.world.get(second, Vehicle).march).toBeNull();
    expect(s.world.get(first, Position)).toEqual(positionOfNode(GOAL.hx, GOAL.hy));
    expect(s.world.get(second, Position)).not.toEqual(positionOfNode(GOAL.hx, GOAL.hy));
  });

  it('rejoins the march route the fight cut short instead of routing to the goal anew', () => {
    const s = sim(grass(40, 12));
    const terrain = s.terrain;
    if (terrain === undefined) throw new Error('map missing');
    const catapult = catapultAt(s, 4, 8, P1);
    houseAt(s, ROADSIDE_HOUSE.hx, ROADSIDE_HOUSE.hy, P2, FRAIL_HOUSE);
    march(s, catapult, true);
    let kept: readonly { hx: number; hy: number }[] | undefined;
    for (let i = 0; i < MARCH_TICKS && kept === undefined; i++) {
      s.step();
      kept = s.world.tryGet(catapult, VehicleMarchRoute)?.nodes;
    }
    const first = kept?.[0];
    if (first === undefined) throw new Error('the fight kept no march route');
    // A roundabout kept way through a far waypoint: a fresh route to the goal would never pass it.
    const via = { hx: 44, hy: 20 };
    const node = (p: { hx: number; hy: number }) => terrain.nodeAt(p.hx, p.hy);
    const toVia = findPath(terrain, node(first), node(via)) ?? [];
    const toGoal = findPath(terrain, node(via), node(GOAL)) ?? [];
    const roundabout = [...toVia, ...toGoal.slice(1)].map((n) => ({
      hx: terrain.xOf(n),
      hy: terrain.yOf(n),
    }));
    s.world.mut(catapult, VehicleMarchRoute).nodes = roundabout;
    let passedVia = false;
    for (let i = 0; i < MARCH_TICKS; i++) {
      s.step();
      const at = nodeOfPosition(s.world.get(catapult, Position).x, s.world.get(catapult, Position).y);
      passedVia ||= at.hx === via.hx && at.hy === via.hy;
      if (s.world.get(catapult, Vehicle).march === null && !s.world.has(catapult, VehicleDrive)) break;
    }
    expect(passedVia).toBe(true);
    expect(s.world.has(catapult, VehicleMarchRoute)).toBe(false);
    expect(s.world.get(catapult, Position)).toEqual(positionOfNode(GOAL.hx, GOAL.hy));
  });

  it('drops the route a fight kept once the march ends otherwise', () => {
    const s = sim(grass(40, 12));
    const catapult = catapultAt(s, 4, 8, P1);
    houseAt(s, ROADSIDE_HOUSE.hx, ROADSIDE_HOUSE.hy, P2, FRAIL_HOUSE);
    march(s, catapult, true);
    for (let i = 0; i < MARCH_TICKS && !s.world.has(catapult, VehicleMarchRoute); i++) s.step();
    expect(s.world.has(catapult, VehicleMarchRoute)).toBe(true);
    s.enqueue(playerCommand(P1, { kind: 'unloadPeople', vehicle: catapult }));
    s.step();
    expect(s.world.get(catapult, Vehicle).march).toBeNull();
    expect(s.world.has(catapult, VehicleMarchRoute)).toBe(false);
    expect(checkInvariants(s.world, s.content)).toEqual([]);
  });

  it('a plain goto drives past the same house without a shot', () => {
    const s = sim(grass(40, 12));
    const catapult = catapultAt(s, 4, 8, P1);
    s.enqueue(playerCommand(P1, { kind: 'setVehicleStance', vehicle: catapult, stance: 'attack' }));
    houseAt(s, ROADSIDE_HOUSE.hx, ROADSIDE_HOUSE.hy, P2, FRAIL_HOUSE);
    march(s, catapult, false);
    s.run(1);
    expect(s.world.get(catapult, Vehicle).march).toBeNull();
    const events = runToGoal(s, catapult, GOAL);
    expect(s.world.get(catapult, Position)).toEqual(positionOfNode(GOAL.hx, GOAL.hy));
    expect(events.filter((ev) => ev.kind === 'projectileLaunched')).toEqual([]);
  });

  it('rests its scan past a bank lined with more unreachable enemies than the memo holds', () => {
    const s = sim(strait(40, 12, 16, 32));
    const goal = { hx: 30, hy: 8 };
    const catapult = catapultAt(s, 4, 8, P1);
    // More houses than the memo holds, all inside the scan of the march's last stretch.
    const bank = UNREACHABLE_TARGET_MEMO_SIZE + 4;
    for (let i = 0; i < bank; i++) houseAt(s, 64 + (i % 3), 5 + 2 * Math.floor(i / 3), P2, TOUGH_HOUSE);
    s.enqueue(playerCommand(P1, { kind: 'moveVehicle', vehicle: catapult, ...toXY(goal), attackMove: true }));
    runToGoal(s, catapult, goal);
    expect(s.world.get(catapult, Position)).toEqual(positionOfNode(goal.hx, goal.hy));
    expect(s.world.get(catapult, Vehicle).march).toBeNull();
  });

  it('gives up an enemy across water it cannot close on and marches on', () => {
    // Cells 16..31 are water: no node of the west bank lies within the far reach of the house.
    const s = sim(strait(40, 12, 16, 32));
    const goal = { hx: 30, hy: 8 };
    const catapult = catapultAt(s, 4, 8, P1);
    const house = houseAt(s, 66, 8, P2, TOUGH_HOUSE);
    s.enqueue(playerCommand(P1, { kind: 'moveVehicle', vehicle: catapult, ...toXY(goal), attackMove: true }));
    const events = runToGoal(s, catapult, goal);
    expect(s.world.get(catapult, Position)).toEqual(positionOfNode(goal.hx, goal.hy));
    expect(s.world.get(catapult, UnreachableTargets)?.entries.map((entry) => entry.target)).toEqual([house]);
    expect(events.filter((ev) => ev.kind === 'projectileLaunched')).toEqual([]);
  });

  it('an ordered attack or a stop ends the march', () => {
    const s = sim(grass(40, 12));
    const catapult = catapultAt(s, 4, 8, P1);
    const house = houseAt(s, ROADSIDE_HOUSE.hx, ROADSIDE_HOUSE.hy, P2, TOUGH_HOUSE);
    march(s, catapult, true);
    s.run(1);
    order(s, catapult, P1, house);
    s.run(1);
    expect(s.world.get(catapult, Vehicle).march).toBeNull();
    march(s, catapult, true);
    s.run(1);
    s.enqueue(playerCommand(P1, { kind: 'stopVehicle', vehicle: catapult }));
    s.run(1);
    expect(s.world.get(catapult, Vehicle).march).toBeNull();
    march(s, catapult, true);
    s.run(1);
    s.enqueue(playerCommand(P1, { kind: 'unloadPeople', vehicle: catapult }));
    s.run(1);
    expect(s.world.get(catapult, Vehicle).march).toBeNull();
  });

  it('a march whose crew steps out is over, and a new crew does not drive it off', () => {
    const s = sim(grass(40, 12));
    const catapult = catapultAt(s, 4, 8, P1);
    const commander = s.world.get(catapult, Vehicle).passengers.find((seat) => seat !== null)?.entity;
    if (commander === undefined) throw new Error('commander');
    march(s, catapult, true);
    s.run(1);
    s.enqueue(playerCommand(P1, { kind: 'detachFromVehicle', entity: commander }));
    s.run(2);
    expect(s.world.get(catapult, Vehicle).march).toBeNull();
  });

  it('ends a march with no route left where it stands, with the no-path note and a new guard', () => {
    const s = sim(strait(40, 12, 16, 32));
    const catapult = catapultAt(s, 4, 8, P1);
    s.enqueue(playerCommand(P1, { kind: 'moveVehicle', vehicle: catapult, x: 20, y: 8, attackMove: true }));
    s.run(1);
    // The goal moves across the strait under the drive, as if the way there had closed.
    const farShore = { hx: 70, hy: 8 };
    s.world.mut(catapult, Vehicle).march = { goal: farShore, restUntil: 0, behindFight: false };
    const refused = collect(s, MARCH_TICKS, ['vehicleMoveRefused']);
    const state = s.world.get(catapult, Vehicle);
    expect(state.march).toBeNull();
    expect(refused.map((ev) => (ev.kind === 'vehicleMoveRefused' ? ev.reason : ''))).toEqual(['noPath']);
    expect(s.world.get(catapult, Position)).toEqual(positionOfNode(20, 8));
    expect(state.guard).toEqual({ hx: 20, hy: 8 });
  });

  it('survives a save round trip mid-march', () => {
    const run = (): Simulation => {
      const s = sim(grass(40, 12), 3);
      const catapult = catapultAt(s, 4, 8, P1);
      houseAt(s, ROADSIDE_HOUSE.hx, ROADSIDE_HOUSE.hy, P2, FRAIL_HOUSE);
      march(s, catapult, true);
      s.run(60);
      return s;
    };
    const s = run();
    const restored = restoreSimulation(parseSaveGame(JSON.parse(serializeSaveGame(exportSaveGame(s)))), {
      content: siegeContent(),
      map: grass(40, 12),
    });
    expect(restored.hashState()).toBe(s.hashState());
    s.run(600);
    restored.run(600);
    expect(restored.hashState()).toBe(s.hashState());
  });

  it('a commander on foot hands its attack-move to the vehicle as a march', () => {
    const s = sim(grass(40, 12));
    const catapult = catapultAt(s, 4, 8, P1);
    const commander = s.world.get(catapult, Vehicle).passengers.find((seat) => seat !== null)?.entity;
    if (commander === undefined) throw new Error('commander');
    s.enqueue(playerCommand(P1, { kind: 'attackMoveUnit', entity: commander, ...toXY(GOAL) }));
    s.run(1);
    expect(s.world.get(catapult, Vehicle).march?.goal).toEqual(GOAL);
  });
});

describe('the scatter roll', () => {
  it('lands every stone of an untrained commander within a quarter of the distance on each axis', () => {
    const s = sim(grass(40, 20), 7);
    const catapult = catapultAt(s, 8, 10, P1, 0);
    const house = houseAt(s, 28, 10, P2, TOUGH_HOUSE); // 20 map points: spread up to 5
    order(s, catapult, P1, house);
    const landings = collect(s, 20 * VEHICLE_ATTACK_CLIP_TICKS, ['projectileHit', 'projectileMissed']);
    expect(landings.length).toBeGreaterThanOrEqual(15);
    for (const ev of landings) {
      if (ev.kind !== 'projectileHit' && ev.kind !== 'projectileMissed') continue;
      expect(Math.abs(ev.at.hx - 28)).toBeLessThanOrEqual(5);
      expect(Math.abs(ev.at.hy - 10)).toBeLessThanOrEqual(5);
    }
    expect(landings.some((ev) => ev.kind === 'projectileMissed')).toBe(true);
  });
});

describe('the ground burst', () => {
  it('flies distance * 8 / speed ticks along its chord, then bursts once with the weapon smoke', () => {
    // The stone follows the arrow's rule: it sits on the aim the tick before its land tick.
    const s = sim(grass(40, 10));
    const catapult = catapultAt(s, 6, 8, P1);
    const house = houseAt(s, 22, 8, P2, TOUGH_HOUSE); // 16 map points east
    order(s, catapult, P1, house);
    let stone: Entity | undefined;
    for (let i = 0; i < VEHICLE_ATTACK_CLIP_TICKS && stone === undefined; i++) {
      s.step();
      for (const ev of s.events.current()) if (ev.kind === 'projectileLaunched') stone = ev.projectile;
    }
    if (stone === undefined) throw new Error('no stone loosed');
    const { launchTick, landTick } = s.world.get(stone, Projectile);
    // The release tick counts toward the flight, so the stone strikes one tick short of it.
    expect(landTick - launchTick).toBe(SIXTEEN_POINT_FLIGHT_TICKS - 1);
    const origin = positionOfNode(6, 8);
    const aim = positionOfNode(22, 8);
    while (s.tick < landTick - 1) {
      s.step();
      const at = s.world.get(stone, Position);
      expect(at.y).toBe(origin.y);
      expect(at.x).toBeGreaterThan(origin.x);
      expect(at.x).toBeLessThanOrEqual(aim.x);
    }
    expect(s.world.get(stone, Position)).toEqual(aim); // on the aim, held for the drawn last segment
    s.step();
    expect(s.world.has(stone, Projectile)).toBe(false);
    expect(s.events.current().filter((ev) => ev.kind === 'groundBurst')).toEqual([
      {
        kind: 'groundBurst',
        projectile: stone,
        munitionType: 2,
        smokeTicks: CATAPULT_SMOKE_TICKS,
        at: { hx: 22, hy: 8 },
      },
    ]);
  });

  it("strikes the owner's own man standing on the landing node (hitself)", () => {
    const s = sim(grass(40, 10));
    const catapult = catapultAt(s, 6, 8, P1);
    const house = houseAt(s, 22, 8, P2);
    const own = fighterAt(s, 22, 8, P1); // stands on the house's anchor node
    s.world.mut(own, Stance).mode = MILITARY_MODE.IGNORE;
    // A civilization's man gains fight experience from the first stone, which would soften the second.
    stampMissionBehaviour(s.world, own, MISSION_BEHAVIOUR.NO_JOB_EXPERIENCE);
    order(s, catapult, P1, house);
    // Damage is summed blow by blow: a fed settler heals between two stones, and the heal of the blow's own
    // tick nets off one point.
    let lost = 0;
    let before = s.world.get(own, Health).hitpoints;
    const hits = collect(s, SHOT_TICKS, ['projectileHit'], () => {
      const now = s.world.get(own, Health).hitpoints;
      lost += Math.max(0, before - now);
      before = now;
    });
    const struck = hits.map((ev) => (ev.kind === 'projectileHit' ? ev.target : -1));
    expect(new Set(struck)).toEqual(new Set([house, own]));
    const ownHits = struck.filter((t) => t === own).length;
    expect(ownHits).toBeGreaterThan(0);
    expect(lost).toBeGreaterThanOrEqual(ownHits * (CATAPULT_VS_BARE - REGENERATION_HITPOINTS_PER_TICK));
  });

  it("wounds an ally's man on the landing node without turning his player hostile", () => {
    const s = sim(grass(40, 10));
    setDiplomacyStance(s.world, P1, P3, 'friend');
    setDiplomacyStance(s.world, P3, P1, 'friend');
    const catapult = catapultAt(s, 6, 8, P1);
    const house = houseAt(s, 22, 8, P2);
    const ally = fighterAt(s, 22, 8, P3);
    s.world.mut(ally, Stance).mode = MILITARY_MODE.IGNORE;
    order(s, catapult, P1, house);
    const hits = collect(s, SHOT_TICKS, ['projectileHit']);
    expect(hits.some((ev) => ev.kind === 'projectileHit' && ev.target === ally)).toBe(true);
    expect(s.world.get(ally, Health).hitpoints).toBeLessThan(s.world.get(ally, Health).max);
    expect(diplomacyStance(s.world, P3, P1)).toBe('friend');
    expect(wasAttackedBy(s.world, P3, P1)).toBe(false);
  });

  it('passes over a man resting inside the house its stone strikes', () => {
    const s = sim(grass(40, 10));
    const house = houseAt(s, 22, 8, P2);
    const inside = fighterAt(s, 22, 8, P2); // on the house's anchor node, but indoors
    const shooter = fighterAt(s, 6, 8, P1);
    // The combat pass and the landing are driven directly, so no planner pass steps the man back out.
    s.step();
    s.world.add(inside, Resting, { at: house });
    const aim = positionOfNode(22, 8);
    const stone = s.world.create();
    s.world.add(stone, Position, { x: aim.x, y: aim.y });
    s.world.add(stone, Projectile, {
      source: shooter,
      target: null,
      player: P1,
      damage: Object.fromEntries(ALL_MATERIALS.map((m) => [String(m), CATAPULT_VS_HOUSE])),
      hitSounds: {},
      weaponMainType: CATAPULT_MAIN_TYPE,
      blowTicks: 0,
      missSounds: {},
      munitionType: 0,
      hitSelf: true,
      area: true,
      originX: aim.x,
      originY: aim.y,
      aimX: aim.x,
      aimY: aim.y,
      cover: null,
      launchTick: s.tick - 1,
      landTick: s.tick,
      impact: { smokeTicks: null },
    });
    const houseBefore = s.world.get(house, Health).hitpoints;
    const ctx = ctxOf(s);
    combatSystem(s.world, ctx);
    projectileSystem(s.world, ctx);
    const struck = s.events
      .current()
      .filter((ev) => ev.kind === 'projectileHit')
      .map((ev) => (ev.kind === 'projectileHit' ? ev.target : -1));
    expect(struck).toEqual([house]);
    expect(s.world.get(house, Health).hitpoints).toBeLessThan(houseBefore);
    expect(s.world.get(inside, Health).hitpoints).toBe(s.world.get(inside, Health).max);
  });

  it('strikes an enemy vehicle whose disc covers the landing node', () => {
    const s = sim(grass(40, 10));
    const catapult = catapultAt(s, 6, 8, P1);
    const target = catapultAt(s, 24, 8, P2); // crewed too: it shoots back, and those hits are filtered out
    order(s, catapult, P1, target);
    const hits = collect(s, SHOT_TICKS, ['projectileHit']).filter(
      (ev) => ev.kind === 'projectileHit' && ev.target === target,
    );
    expect(hits.length).toBeGreaterThan(0);
    expect(3000 - s.world.get(target, Health).hitpoints).toBeGreaterThanOrEqual(
      hits.length * CATAPULT_VS_VEHICLE,
    );
  });
});

describe('wall demolition', () => {
  it('knocks its whole house column off a wall per stone and razes it once none is left', () => {
    const at = { hx: 22, hy: 8 };
    const s = sim(grass(40, 10, true));
    s.enqueueSetup({
      kind: 'placePalisade',
      gfxIndex: WALL_TYPE,
      x: at.hx,
      y: at.hy,
      tribe: VIKING,
      owner: P2,
    });
    s.step();
    const [wall] = s.world.query(Palisade);
    if (wall === undefined) throw new Error('no wall stood up');
    const catapult = catapultAt(s, 6, 8, P1);
    s.enqueue(
      playerCommand(P1, {
        kind: 'attackWithVehicle',
        vehicle: catapult,
        target: { kind: 'ground', ...at },
      }),
    );
    const struck = collect(s, VEHICLE_ATTACK_CLIP_TICKS + VEHICLE_SHOT_SETTLE_TICKS, ['projectileHit']);
    expect(struck.map((ev) => (ev.kind === 'projectileHit' ? ev.target : -1))).toEqual([wall]);
    expect(s.world.get(wall, Health).hitpoints).toBe(WALL_HITPOINTS - CATAPULT_VS_HOUSE);
    collect(s, 3 * VEHICLE_ATTACK_CLIP_TICKS, ['projectileHit']);
    expect(s.world.isAlive(wall)).toBe(false);
  });
});

describe('vehicles as targets', () => {
  it('frightens a fleer only while armed: a catapult, never a cart', () => {
    const s = sim(grass(20, 6));
    const civilian = fighterAt(s, 4, 4, P1);
    const cart = createVehicle(s.world, ctxOf(s), {
      vehicleType: HANDCART,
      x: 8,
      y: 4,
      tribe: VIKING,
      owner: P2,
    });
    const catapult = createVehicle(s.world, ctxOf(s), {
      vehicleType: CATAPULT,
      x: 12,
      y: 4,
      tribe: VIKING,
      owner: P2,
    });
    if (cart === null || catapult === null) throw new Error('vehicle types');
    const ctx = ctxOf(s);
    const fears = (t: Entity): boolean =>
      isFleeThreat(s.world, ctx, civilian, settlerIdentity(s.world, s.content, civilian), t, new Set());
    expect(fears(cart)).toBe(false);
    expect(fears(catapult)).toBe(true);
  });

  it('an archer in the attack stance shoots an enemy cart down and the cleanup wrecks it', () => {
    const s = sim(grass(20, 6));
    fighterAt(s, 4, 4, P1, ARCHER);
    const cart = createVehicle(s.world, ctxOf(s), {
      vehicleType: HANDCART,
      x: 12,
      y: 4,
      tribe: VIKING,
      owner: P2,
    });
    if (cart === null) throw new Error('cart');
    const wrecked = collect(s, 200, ['vehicleDestroyed']);
    expect(wrecked.map((ev) => (ev.kind === 'vehicleDestroyed' ? ev.cause : ''))).toEqual(['destroyed']);
    expect(s.world.isAlive(cart)).toBe(false);
  });

  it('an ordered swordsman closes on an enemy catapult and batters its hull down', () => {
    const s = sim(grass(30, 6));
    const soldier = fighterAt(s, 2, 4, P1);
    s.world.mut(soldier, Stance).mode = MILITARY_MODE.IGNORE; // no auto-engagement: the order alone sends it
    const target = createVehicle(s.world, ctxOf(s), {
      vehicleType: CATAPULT,
      x: 14,
      y: 4,
      tribe: VIKING,
      owner: P2,
    });
    if (target === null) throw new Error('catapult'); // uncrewed: it cannot shoot back
    s.enqueue(playerCommand(P1, { kind: 'attackUnit', entity: soldier, target }));
    const wrecked = collect(s, 400, ['vehicleDestroyed']);
    expect(wrecked.map((ev) => (ev.kind === 'vehicleDestroyed' ? ev.entity : -1))).toEqual([target]);
  });

  it('a fighter looking for an enemy takes a vehicle ahead of a nearer house', () => {
    const s = sim(grass(30, 10));
    const soldier = fighterAt(s, 10, 8, P1);
    houseAt(s, 14, 8, P2, TOUGH_HOUSE);
    const cart = createVehicle(s.world, ctxOf(s), {
      vehicleType: HANDCART,
      x: 20,
      y: 8,
      tribe: VIKING,
      owner: P2,
    });
    if (cart === null) throw new Error('cart');
    combatSystem(s.world, ctxOf(s));
    expect(s.world.get(soldier, Engagement).target).toBe(cart);
  });

  it('a fighter looking for an enemy takes a catapult ahead of a nearer civilian', () => {
    const s = sim(grass(30, 10));
    const soldier = fighterAt(s, 10, 8, P1);
    fighterAt(s, 13, 8, P2, IDLE);
    const catapult = catapultAt(s, 24, 8, P2);
    combatSystem(s.world, ctxOf(s));
    expect(s.world.get(soldier, Engagement).target).toBe(catapult);
  });

  it("a trained swordsman's blow on a vehicle is the bare column, unraised by his experience", () => {
    const s = sim(grass(20, 6));
    const soldier = fighterAt(s, 6, 4, P1);
    s.world
      .mut(soldier, SettlerProgress)
      .experience.set(FIGHT_EXPERIENCE_TYPE.PERSONAL, FIGHT_EXPERIENCE_FULL_UNITS);
    const target = createVehicle(s.world, ctxOf(s), {
      vehicleType: CATAPULT,
      x: 7,
      y: 4,
      tribe: VIKING,
      owner: P2,
    });
    if (target === null) throw new Error('catapult');
    s.enqueue(playerCommand(P1, { kind: 'attackUnit', entity: soldier, target }));
    let swing: number | null = null;
    for (let tick = 0; tick < SHOT_TICKS && swing === null; tick++) {
      s.step();
      const effect = s.world.tryGet(soldier, CurrentAtomic)?.effect;
      if (effect?.kind === 'attack') swing = effect.damage;
    }
    expect(swing).toBe(MACE_VS_VEHICLE);
  });

  it('VehiclesDied holds once the vehicle carrying the mission id is gone', () => {
    const s = sim(grass(20, 6));
    const MISSION_ID = 12;
    const cart = createVehicle(s.world, ctxOf(s), {
      vehicleType: HANDCART,
      x: 12,
      y: 4,
      tribe: VIKING,
      owner: P2,
      missionId: MISSION_ID,
    });
    if (cart === null) throw new Error('cart');
    expect(missionGroupGone(s.world, 'vehicle', MISSION_ID)).toBe(false);
    fighterAt(s, 4, 4, P1, ARCHER);
    s.run(200);
    expect(missionGroupGone(s.world, 'vehicle', MISSION_ID)).toBe(true);
  });
});

describe('a besieger the catapult strikes', () => {
  it('turns from the nearer house it holds on the catapult, which holds the first combat rank', () => {
    const s = sim(grass(30, 4));
    const house = houseAt(s, 2, 0, P2);
    const besieger = fighterAt(s, 4, 0, P1);
    const catapult = catapultAt(s, 40, 0, P2);
    s.world.add(besieger, Engagement, { repathAt: s.tick, target: house });
    resolveCombatHit(s.world, ctxOf(s), catapult, besieger, { damage: 1 }, [], 'projectile');
    expect(s.world.get(besieger, Engagement).target).toBe(catapult);
  });
});
