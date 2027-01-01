import { type ContentSet, parseContentSet } from '@open-northland/data';
import { describe, expect, it } from 'vitest';
import {
  AttackOrder,
  Building,
  DefenceMode,
  JobAssignment,
  Militia,
  Position,
  Projectile,
  Rider,
  SeatOffenders,
  Settler,
  Sheltering,
  seatPassenger,
  setDiplomacyStance,
  UnderConstruction,
  Upgrading,
  Vehicle,
  vehiclePassengers,
} from '../../../../../src/components/index.js';
import { fx } from '../../../../../src/core/fixed.js';
import type { Entity } from '../../../../../src/ecs/world.js';
import {
  exportSaveGame,
  parseSaveGame,
  positionOfNode,
  restoreSimulation,
  Simulation,
  serializeSaveGame,
} from '../../../../../src/index.js';
import { nodeOfPosition } from '../../../../../src/nav/halfcell.js';
import {
  ALARM_MARGIN_NODES,
  MILITIA_HOLD_TICKS,
  MILITIA_PER_ZONE_MAX,
  SCOUT_CHASE_HOLD_TICKS,
  SCOUT_CHASERS_PER_SCOUT,
  THREAT_STAND_DOWN_MARGIN_NODES,
  threatWatchNodes,
} from '../../../../../src/systems/ai-shared/military/defence/index.js';
import { wallSpanOf } from '../../../../../src/systems/ai-shared/military/defence/walls.js';
import { settlementDefenceSystem } from '../../../../../src/systems/ai-shared/military/settlement-defence.js';
import {
  COMPUTER_DECISION_INTERVAL_TICKS,
  computerDecisionSlot,
  MILITARY_DECISION_PHASE,
} from '../../../../../src/systems/computer-player/index.js';
import { DEMOBILIZE_UNTIL_TICK } from '../../../../../src/systems/computer-player/workforce/demobilize.js';
import { noteOffence } from '../../../../../src/systems/conflict/offenders.js';
import { setAiControl } from '../../../../../src/systems/orders/ai.js';
import { assignWorker } from '../../../../../src/systems/orders/work/employment.js';
import { WEAPON_MAIN_TYPE } from '../../../../../src/systems/readviews/index.js';
import { entityNode } from '../../../../../src/systems/spatial/nodes.js';
import { boardRider, createVehicle } from '../../../../../src/systems/vehicles/index.js';
import { aiContent } from '../../../../fixtures/ai-content.js';
import { placing } from '../../../../fixtures/buildings.js';
import { ctxOf } from '../../../../fixtures/context.js';
import { grassNodeMap } from '../../../../fixtures/terrain.js';
import { distanceFromWalls } from '../../../../fixtures/walls.js';

const VIKING = 1;
const SEAT = 2;
const FOE = 3;
const HQ_TYPE = 1;
const BARRACKS_TYPE = 12;
/** A store with carrier seats: neither a stronghold nor a shelter. */
const STORE_TYPE = 13;
const TOWER_TYPE = 15;
const WALL_TYPE = 16;
/** The headquarters' shelter room in the AI fixture. */
const HQ_SHELTER_ROOM = 20;
const CIVILIST = 6;
const BUILDER = 7;
const HUNTER = 15;
const CARRIER = 24;
const SCOUT = 27;
const SPEARMAN = 32;
const HUNTER_BOW = 30;
/** The bow's damage against an unarmoured man. */
const HUNTER_BOW_DAMAGE = 700;
const MAP = { width: 128, height: 96 };
const HQ_AT = { x: 24, y: 20 };
/** Where the raider waits while the town is set up, out of every soldier's sight. */
const FAR_OFF = { x: 120, y: 90 };
/** Inside the headquarters' watch band, beyond the bow's near reach of the seat's people. */
const RAIDER_OFFSET = 12;
/** The carrier seats of the headquarters and of the store. */
const CARRIER_SEATS = 3;
/** Far outside the headquarters' zone. */
const ELSEWHERE = { x: 70, y: 80 };
/** Enough people that the per-zone cap, not the seat's share of its people, binds. */
const CROWD = 24;
/** The seat's first defence decision while the computer player runs it. */
const DEFENCE_TICK = computerDecisionSlot(SEAT) + MILITARY_DECISION_PHASE;
/** The first of the seat's decisions after a militia armed at {@link DEFENCE_TICK} may stand down. */
const STAND_DOWN_TICK = DEFENCE_TICK + decisionsOver(MILITIA_HOLD_TICKS) * COMPUTER_DECISION_INTERVAL_TICKS;
/** The handcart this file adds to the AI fixture, its vehicle job and its hitpoints. */
const HANDCART = 1;
const HANDCART_JOB = 50;
const HANDCART_HITPOINTS = 1000;
/** Past the scout's band, inside the leash his chasers hold. */
const RIM_OFFSET = 3;

/** How many of the seat's decisions `ticks` spans, rounded up. */
function decisionsOver(ticks: number): number {
  return Math.ceil(ticks / COMPUTER_DECISION_INTERVAL_TICKS);
}

/** The AI fixture with the hunter's trade and bow, and a handcart. */
function content(): ContentSet {
  const base = aiContent();
  const bow = base.weapons.find((w) => w.mainType === WEAPON_MAIN_TYPE.BOW);
  const civilian = base.jobs.find((j) => j.typeId === CIVILIST);
  if (bow === undefined || civilian === undefined) throw new Error('setup: the AI fixture lost its bow');
  return parseContentSet({
    ...base,
    jobs: [
      ...base.jobs,
      { ...civilian, typeId: HUNTER, id: 'hunter', name: 'hunter', plays: { profession: HUNTER } },
    ],
    weapons: [
      ...base.weapons,
      { ...bow, typeId: HUNTER_BOW, id: 'hunter_bow', jobType: HUNTER, damage: { '0': HUNTER_BOW_DAMAGE } },
    ],
    vehicles: [
      ...base.vehicles,
      {
        typeId: HANDCART,
        id: 'handcart',
        jobId: HANDCART_JOB,
        stockSlots: 0,
        logicSize: 0,
        cargoGoods: [],
        passengerJobs: [CARRIER],
        commanderJob: CARRIER,
        hitpoints: HANDCART_HITPOINTS,
      },
    ],
  });
}

function emptyLand(): Simulation {
  return new Simulation({ seed: 1, content: content(), map: grassNodeMap(MAP.width, MAP.height) });
}

function town(): { sim: Simulation; hq: Entity } {
  const sim = emptyLand();
  return { sim, hq: build(sim, HQ_TYPE, HQ_AT) };
}

/** A building of the seat's, standing finished. */
function build(sim: Simulation, type: number, at: { x: number; y: number }): Entity {
  const before = new Set(sim.world.query(Building));
  sim.enqueueSetup({ kind: 'placeBuilding', ...placing(sim.content, type, VIKING), ...at, owner: SEAT });
  sim.step();
  const built = [...sim.world.query(Building)].find((e) => !before.has(e));
  if (built === undefined) throw new Error('setup: the building was refused');
  return built;
}

/** Fill the carrier seats of `building` with the seat's people beside it. */
function carriersAt(sim: Simulation, building: Entity): Entity[] {
  const carriers = crowd(sim, CARRIER_SEATS);
  for (const entity of carriers) {
    assignWorker(sim.world, ctxOf(sim), {
      kind: 'assignWorker',
      entity,
      building,
      jobPriority: [CARRIER],
    });
  }
  return carriers;
}

/** People far outside the zone, so the seat's share of its people leaves the zone cap binding. */
function crowdElsewhere(sim: Simulation): Entity[] {
  return Array.from({ length: CROWD }, (_, i) =>
    spawn(sim, CIVILIST, ELSEWHERE.x - CROWD + i, ELSEWHERE.y, SEAT),
  );
}

function spawn(sim: Simulation, jobType: number, x: number, y: number, owner: number): Entity {
  const before = new Set(sim.world.query(Settler));
  sim.enqueueSetup({ kind: 'spawnSettler', jobType, x, y, tribe: VIKING, owner });
  sim.step();
  const spawned = [...sim.world.query(Settler)].find((e) => !before.has(e));
  if (spawned === undefined) throw new Error('setup: the spawn was refused');
  return spawned;
}

/** `count` of the seat's civilians in a row below the headquarters. */
function crowd(sim: Simulation, count: number): Entity[] {
  return Array.from({ length: count }, (_, i) => spawn(sim, CIVILIST, HQ_AT.x - 8 + i, HQ_AT.y + 8, SEAT));
}

/** `seat` runs the computer player, the map AI alone, or nobody (a human). */
function control(sim: Simulation, seat: 'computer' | 'map' | 'human'): void {
  if (seat === 'human') return;
  setAiControl(sim.world, ctxOf(sim), {
    kind: 'setAiControl',
    player: SEAT,
    enabled: true,
    ...(seat === 'computer' ? {} : { computerEnabled: false }),
  });
}

/** An enemy spearman, stepped into the town with no tick between. */
function raiderIn(sim: Simulation): Entity {
  const raider = spawn(sim, SPEARMAN, FAR_OFF.x, FAR_OFF.y, FOE);
  sim.world.add(raider, Position, positionOfNode(HQ_AT.x + RAIDER_OFFSET, HQ_AT.y));
  return raider;
}

/** An enemy scout, stepped onto the headquarters' row `distance` from it with no tick between. */
function scoutAt(sim: Simulation, hq: Entity, distance: number): Entity {
  const scout = spawn(sim, SCOUT, FAR_OFF.x, FAR_OFF.y, FOE);
  standAt(sim, hq, scout, distance);
  return scout;
}

/** Stand `e` on the headquarters' row, `distance` east of its nearest wall, where the bands are measured
 *  from. */
function standAt(sim: Simulation, hq: Entity, e: Entity, distance: number): void {
  const terrain = sim.terrain;
  if (terrain === undefined) throw new Error('setup: no terrain');
  const at = terrain.coordsOf(entityNode(sim.world, terrain, hq));
  let x = at.x;
  while (distanceFromWalls(sim, hq, x, at.y) < distance) x++;
  sim.world.add(e, Position, positionOfNode(x, at.y));
}

/** Ring the headquarters' alarm and fill its shelter with the first of `people`; the rest cannot get in. */
function shelterFull(sim: Simulation, hq: Entity, people: readonly Entity[]): Entity[] {
  sim.world.add(hq, DefenceMode, {});
  for (const e of people.slice(0, HQ_SHELTER_ROOM)) sim.world.add(e, Sheltering, { shelter: hq });
  return people.slice(HQ_SHELTER_ROOM);
}

/** The computer player turns the soldiers a seat holds at the start into builders, so a fixture keeping
 *  its soldier spawns him once that window has passed and decides on a slot after it. */
function pastStartSoldiers(sim: Simulation): void {
  sim.run(DEMOBILIZE_UNTIL_TICK);
}
const LATE_DEFENCE_TICK =
  DEFENCE_TICK +
  Math.ceil(DEMOBILIZE_UNTIL_TICK / COMPUTER_DECISION_INTERVAL_TICKS) * COMPUTER_DECISION_INTERVAL_TICKS;

function decide(sim: Simulation, tick = DEFENCE_TICK): void {
  settlementDefenceSystem(sim.world, { ...ctxOf(sim), tick });
}

function militia(sim: Simulation): Entity[] {
  return [...sim.world.query(Militia)].sort((a, b) => a - b);
}

function band(sim: Simulation): number {
  return threatWatchNodes(ctxOf(sim), VIKING) + ALARM_MARGIN_NODES;
}

describe('computer defence - desperate militia', () => {
  it('arms the people its rung shelters cannot hold against an overwhelming raid, up to the zone cap', () => {
    const { sim, hq } = town();
    control(sim, 'computer');
    const people = crowd(sim, CROWD);
    shelterFull(sim, hq, people);
    const raider = raiderIn(sim);
    // The full shelter's claims as the decision finds them.
    const outside = people.filter((e) => !sim.world.has(e, Sheltering));

    decide(sim);

    const armed = militia(sim);
    expect(armed).toHaveLength(MILITIA_PER_ZONE_MAX);
    for (const e of armed) {
      expect(outside).toContain(e);
      expect(sim.world.get(e, Settler).jobType).toBe(HUNTER);
      expect(sim.world.get(e, AttackOrder).target).toBe(raider);
      expect(sim.world.get(e, Militia).zone).toBe(hq);
    }
    // A second decision on the same zone arms nobody more.
    decide(sim, DEFENCE_TICK + COMPUTER_DECISION_INTERVAL_TICKS);
    expect(militia(sim)).toEqual(armed);

    // And the hunters shoot him.
    const shooters = new Set<Entity>();
    for (let t = 0; t < COMPUTER_DECISION_INTERVAL_TICKS && shooters.size === 0; t++) {
      sim.step();
      for (const shot of sim.world.query(Projectile)) {
        const { source, target } = sim.world.get(shot, Projectile);
        if (target === raider && armed.includes(source)) shooters.add(source);
      }
    }
    expect(shooters.size).toBeGreaterThan(0);
  });

  it('arms nobody against a raid its soldiers roughly match, even with them already in the fight', () => {
    const { sim, hq } = town();
    pastStartSoldiers(sim);
    control(sim, 'computer');
    const soldier = spawn(sim, SPEARMAN, HQ_AT.x, HQ_AT.y + 6, SEAT);
    shelterFull(sim, hq, crowd(sim, CROWD));
    const raider = raiderIn(sim);

    decide(sim, LATE_DEFENCE_TICK);
    expect(militia(sim)).toEqual([]);

    sim.world.add(soldier, AttackOrder, { target: raider });
    decide(sim, LATE_DEFENCE_TICK + COMPUTER_DECISION_INTERVAL_TICKS);
    expect(militia(sim)).toEqual([]);
  });

  it('puts a militiaman back to his trade and workplace, off any vehicle, once the zone has been safe the hold', () => {
    const sim = emptyLand();
    const store = build(sim, STORE_TYPE, HQ_AT);
    const carriers = carriersAt(sim, store);
    crowdElsewhere(sim);
    // Only now, so the computer player's own staffing leaves the setup as it is.
    control(sim, 'computer');
    const raider = raiderIn(sim);
    decide(sim);
    const armed = militia(sim);
    expect(armed).toEqual(carriers);
    for (const e of armed) expect(sim.world.has(e, JobAssignment)).toBe(false);
    // One of them rides a handcart meanwhile: he steps off it to take his post again.
    const [crew] = armed;
    if (crew === undefined) throw new Error('setup: nobody was armed');
    const p = sim.world.get(crew, Position);
    const at = nodeOfPosition(p.x, p.y);
    const cart = createVehicle(sim.world, ctxOf(sim), {
      vehicleType: HANDCART,
      tribe: VIKING,
      owner: SEAT,
      x: at.hx,
      y: at.hy,
    });
    if (cart === null || !seatPassenger(sim.world, cart, crew)) throw new Error('setup: no cart seat');
    boardRider(sim.world, crew, cart);
    expect(sim.world.has(crew, Position)).toBe(false);

    sim.world.destroy(raider);
    decide(sim, STAND_DOWN_TICK - COMPUTER_DECISION_INTERVAL_TICKS);
    expect(militia(sim)).toEqual(armed);
    decide(sim, STAND_DOWN_TICK);

    expect(militia(sim)).toEqual([]);
    for (const e of armed) {
      expect(sim.world.get(e, Settler).jobType).toBe(CARRIER);
      expect(sim.world.get(e, JobAssignment).workplace).toBe(store);
      expect(sim.world.has(e, Rider)).toBe(false);
    }
    expect(sim.world.has(crew, Position)).toBe(true);
    expect(vehiclePassengers(sim.world.get(cart, Vehicle))).toEqual([]);
  });

  it('arms only people without a trade while its headquarters stands, against a raid and a scout', () => {
    for (const enemy of ['raider', 'scout'] as const) {
      const { sim, hq } = town();
      const workers = [...carriersAt(sim, hq), spawn(sim, BUILDER, HQ_AT.x + 4, HQ_AT.y + 8, SEAT)];
      shelterFull(sim, hq, crowdElsewhere(sim));
      control(sim, 'computer');
      if (enemy === 'raider') raiderIn(sim);
      else scoutAt(sim, hq, RAIDER_OFFSET);

      decide(sim);
      expect(militia(sim)).toEqual([]);

      const jobless = spawn(sim, CIVILIST, HQ_AT.x - 10, HQ_AT.y + 8, SEAT);
      decide(sim, DEFENCE_TICK + COMPUTER_DECISION_INTERVAL_TICKS);
      expect(militia(sim)).toEqual([jobless]);
      for (const e of workers) expect(sim.world.get(e, Settler).jobType).not.toBe(HUNTER);
    }
  });

  it('arms its carriers, then its other workers, after the jobless once no stronghold stands', () => {
    const sim = emptyLand();
    const store = build(sim, STORE_TYPE, HQ_AT);
    const carriers = carriersAt(sim, store);
    const builder = spawn(sim, BUILDER, HQ_AT.x + RAIDER_OFFSET - 2, HQ_AT.y, SEAT);
    const jobless = spawn(sim, CIVILIST, HQ_AT.x - 10, HQ_AT.y + 8, SEAT);
    crowdElsewhere(sim);
    control(sim, 'computer');
    raiderIn(sim);

    decide(sim);
    expect(militia(sim)).toEqual([...carriers, jobless]);

    sim.world.destroy(jobless);
    decide(sim, DEFENCE_TICK + COMPUTER_DECISION_INTERVAL_TICKS);
    expect(militia(sim)).toEqual([...carriers, builder]);
  });

  it('spares its workers for any standing tower, barracks or headquarters, not for a wall or a foundation', () => {
    const upgrade = { target: TOWER_TYPE, savedStock: new Map(), seeded: new Map() };
    const cases = [
      { type: HQ_TYPE, state: 'built', armed: 0 },
      { type: TOWER_TYPE, state: 'built', armed: 0 },
      { type: BARRACKS_TYPE, state: 'built', armed: 0 },
      { type: TOWER_TYPE, state: 'upgrading', armed: 0 },
      { type: TOWER_TYPE, state: 'foundation', armed: CARRIER_SEATS },
      { type: WALL_TYPE, state: 'built', armed: CARRIER_SEATS },
    ] as const;
    for (const { type, state, armed } of cases) {
      const sim = emptyLand();
      carriersAt(sim, build(sim, STORE_TYPE, HQ_AT));
      const far = build(sim, type, ELSEWHERE);
      crowdElsewhere(sim);
      control(sim, 'computer');
      raiderIn(sim);
      if (state !== 'built') sim.world.add(far, UnderConstruction, { labor: fx.fromInt(0) });
      if (state === 'upgrading') sim.world.add(far, Upgrading, upgrade);

      decide(sim);

      expect(militia(sim), `${type} ${state}`).toHaveLength(armed);
    }
  });

  it('stands its militia down and forgets its offenders once the computer stops running the seat', () => {
    const handovers = [
      { kind: 'setAiControl', player: SEAT, enabled: false },
      { kind: 'setAiControl', player: SEAT, enabled: true, computerEnabled: false },
    ] as const;
    for (const handover of handovers) {
      const { sim, hq } = town();
      control(sim, 'computer');
      const people = crowd(sim, CROWD);
      shelterFull(sim, hq, people);
      noteOffence(sim.world, ctxOf(sim), raiderIn(sim), SEAT);
      const trades = new Map(people.map((e) => [e, sim.world.get(e, Settler).jobType]));
      decide(sim);
      const armed = militia(sim);
      expect(armed).toHaveLength(MILITIA_PER_ZONE_MAX);
      expect([...sim.world.query(SeatOffenders)]).toHaveLength(1);

      setAiControl(sim.world, ctxOf(sim), handover);

      expect(militia(sim)).toEqual([]);
      for (const e of armed) expect(sim.world.get(e, Settler).jobType).toBe(trades.get(e));
      expect([...sim.world.query(SeatOffenders)]).toEqual([]);
    }
  });

  it('never arms the people of a human seat or one only the map AI runs, against a raid or a scout', () => {
    for (const seat of ['human', 'map'] as const) {
      const { sim, hq } = town();
      control(sim, seat);
      shelterFull(sim, hq, crowd(sim, CROWD));
      raiderIn(sim);
      scoutAt(sim, hq, RAIDER_OFFSET);

      for (let tick = 0; tick < COMPUTER_DECISION_INTERVAL_TICKS; tick++) decide(sim, tick);

      expect(militia(sim)).toEqual([]);
    }
  });

  it('keeps its militia through a save', () => {
    const { sim, hq } = town();
    control(sim, 'computer');
    shelterFull(sim, hq, crowd(sim, CROWD));
    raiderIn(sim);
    scoutAt(sim, hq, RAIDER_OFFSET);
    decide(sim);

    const restored = restoreSimulation(parseSaveGame(JSON.parse(serializeSaveGame(exportSaveGame(sim)))), {
      content: sim.content,
      map: grassNodeMap(MAP.width, MAP.height),
    });

    expect(restored.hashState()).toBe(sim.hashState());
    expect(militia(restored)).toEqual(militia(sim));
  });
});

describe('computer defence - scout chasers', () => {
  it('with no soldier, arms two hunters at a scout walking in, and puts them back soon after he leaves', () => {
    const { sim, hq } = town();
    control(sim, 'computer');
    const people = crowd(sim, CROWD);
    const trades = new Map(people.map((e) => [e, sim.world.get(e, Settler).jobType]));
    const scout = scoutAt(sim, hq, RAIDER_OFFSET);

    decide(sim);

    const chasers = militia(sim);
    expect(chasers).toHaveLength(SCOUT_CHASERS_PER_SCOUT);
    const terrain = sim.terrain;
    if (terrain === undefined) throw new Error('setup: no terrain');
    const span = wallSpanOf(sim.world, ctxOf(sim), terrain, hq);
    for (const e of chasers) {
      expect(sim.world.get(e, Settler).jobType).toBe(HUNTER);
      expect(sim.world.get(e, Militia).quarry).toBe(scout);
      expect(sim.world.get(e, AttackOrder).target).toBe(scout);
      expect(sim.world.get(e, AttackOrder).leash?.radius).toBe(
        band(sim) + span + THREAT_STAND_DOWN_MARGIN_NODES,
      );
    }
    decide(sim, DEFENCE_TICK + COMPUTER_DECISION_INTERVAL_TICKS);
    expect(militia(sim)).toEqual(chasers);

    // He walks off past the leash: they hold the short hold, then go back to their trades.
    const left = DEFENCE_TICK + COMPUTER_DECISION_INTERVAL_TICKS;
    standAt(sim, hq, scout, band(sim) + THREAT_STAND_DOWN_MARGIN_NODES + RIM_OFFSET);
    const release = left + decisionsOver(SCOUT_CHASE_HOLD_TICKS) * COMPUTER_DECISION_INTERVAL_TICKS;
    decide(sim, release - COMPUTER_DECISION_INTERVAL_TICKS);
    expect(militia(sim)).toEqual(chasers);
    decide(sim, release);

    expect(militia(sim)).toEqual([]);
    for (const e of chasers) expect(sim.world.get(e, Settler).jobType).toBe(trades.get(e));
  });

  it('stands its chasers down after the hold once the scout is no longer an enemy, though he stays', () => {
    const { sim, hq } = town();
    control(sim, 'computer');
    const people = crowd(sim, CROWD);
    const trades = new Map(people.map((e) => [e, sim.world.get(e, Settler).jobType]));
    scoutAt(sim, hq, RAIDER_OFFSET);
    decide(sim);
    const chasers = militia(sim);
    expect(chasers).toHaveLength(SCOUT_CHASERS_PER_SCOUT);

    setDiplomacyStance(sim.world, SEAT, FOE, 'neutral');
    setDiplomacyStance(sim.world, FOE, SEAT, 'neutral');
    const release = DEFENCE_TICK + decisionsOver(SCOUT_CHASE_HOLD_TICKS) * COMPUTER_DECISION_INTERVAL_TICKS;
    decide(sim, release);

    expect(militia(sim)).toEqual([]);
    for (const e of chasers) expect(sim.world.get(e, Settler).jobType).toBe(trades.get(e));
  });

  it('keeps its scout chasers on their quarry through a save', () => {
    const { sim, hq } = town();
    control(sim, 'computer');
    crowd(sim, CROWD);
    const scout = scoutAt(sim, hq, RAIDER_OFFSET);
    decide(sim);

    const restored = restoreSimulation(parseSaveGame(JSON.parse(serializeSaveGame(exportSaveGame(sim)))), {
      content: sim.content,
      map: grassNodeMap(MAP.width, MAP.height),
    });

    expect(restored.hashState()).toBe(sim.hashState());
    const chasers = militia(restored);
    expect(chasers).toHaveLength(SCOUT_CHASERS_PER_SCOUT);
    for (const e of chasers) expect(restored.world.get(e, Militia).quarry).toBe(scout);
  });
});
