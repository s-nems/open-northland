import { MISSION_BEHAVIOUR, NAMED_SEAT_PLAYER } from '@open-northland/data';
import { describe, expect, it } from 'vitest';
import {
  Age,
  BonePile,
  Building,
  Damaged,
  Equipment,
  Health,
  Owner,
  Position,
  playerTally,
  stampMissionId,
} from '../../../../src/components/index.js';
import type { Entity } from '../../../../src/ecs/world.js';
import type { Simulation } from '../../../../src/index.js';
import { blessedHitpointCeiling } from '../../../../src/systems/lifecycle/temple/index.js';
import type { MissionResultOp } from '../../../../src/systems/missions/index.js';
import type { MissionPass } from '../../../../src/systems/missions/pass.js';
import { executeResult } from '../../../../src/systems/missions/results/index.js';
import { missionHumans } from '../../../../src/systems/missions/targets.js';
import { boardRider, createVehicle } from '../../../../src/systems/vehicles/index.js';
import { placing } from '../../../fixtures/buildings.js';
import { ctxOf } from '../../../fixtures/context.js';
import {
  HUT,
  HUT_LARGE,
  houseContent,
  POINT,
  SOLDIER,
  scriptedSim,
  spawn,
  stamped,
  VIKING,
} from '../support.js';

const OWNER = 0;
const OTHER_SEAT = 1;
const GROUP = 21;
const SHIELDED = 22;
const STRANGER = 23;
const AREA = { point: POINT, range: 3 };
const QUARTER_PCT = 25;
/** A pool four quarter lines take whole only when each rounds up. */
const ODD_POOL = 1001;
/** One tick places the setup units. */
const PLACED = 1;
const HANDCART = 1;
/** The fixture's small healing draught, which a blow's wound would have him drink. */
const HEALING_DRAUGHT = 16;
/** A job a handcart seats, unlike a soldier's. */
const SCOUT = 27;

function passOf(sim: Simulation): MissionPass {
  return {
    world: sim.world,
    ctx: ctxOf(sim),
    script: { missions: [] },
    records: [],
    counters: [],
    movedPlaces: [],
    clock: 0,
    report: () => {},
    reportFailed: () => {},
    checking: new Set(),
    halted: false,
  };
}

const run = (sim: Simulation, op: MissionResultOp): void => executeResult(passOf(sim), 0, op);
const hitpoints = (sim: Simulation, e: Entity): number => sim.world.get(e, Health).hitpoints;

/** Three soldiers on the point: one of the owner, one of another seat, one of the owner a script made
 *  invulnerable. */
function soldiers(): Simulation {
  const sim = scriptedSim([], houseContent());
  spawn(sim, { player: OWNER, job: SOLDIER, missionId: GROUP });
  spawn(sim, { player: OTHER_SEAT, job: SOLDIER, missionId: STRANGER });
  spawn(sim, {
    player: OWNER,
    job: SOLDIER,
    missionId: SHIELDED,
    behaviourFlags: MISSION_BEHAVIOUR.INVULNERABLE,
  });
  sim.run(PLACED);
  return sim;
}

/** One house of the owner on the point, stamped with the group: finished, or a site still rising. */
function house(type = HUT_LARGE, site = false): { readonly sim: Simulation; readonly house: Entity } {
  const sim = scriptedSim([], houseContent());
  sim.enqueueSetup({
    kind: 'placeBuilding',
    ...placing(sim.content, type, VIKING),
    x: POINT.hx,
    y: POINT.hy,
    owner: OWNER,
    underConstruction: site,
  });
  sim.run(PLACED);
  const [placed] = [...sim.world.query(Building, Health)];
  if (placed === undefined) throw new Error('no house');
  stampMissionId(sim.world, placed, GROUP);
  return { sim, house: placed };
}

const damagePeople = (
  player: number,
  amount: number,
  percent?: true,
): Extract<MissionResultOp, { opcode: 'DamageHumansInArea' }> => ({
  opcode: 'DamageHumansInArea',
  player,
  ...AREA,
  amount,
  ...(percent === undefined ? {} : { percent }),
});

describe('damagePeopleInArea', () => {
  it("wounds the seat's people in points, every seat's by a share rounded up, and spares the invulnerable", () => {
    const sim = soldiers();
    const [mine, theirs, shielded] = [GROUP, STRANGER, SHIELDED].map((id) => stamped(sim, id));
    if (mine === undefined || theirs === undefined || shielded === undefined) throw new Error('unplaced');
    const full = hitpoints(sim, mine);
    run(sim, damagePeople(OWNER, 10));
    expect([hitpoints(sim, mine), hitpoints(sim, theirs), hitpoints(sim, shielded)]).toEqual([
      full - 10,
      full,
      full,
    ]);
    run(sim, damagePeople(NAMED_SEAT_PLAYER, QUARTER_PCT, true));
    const quarter = Math.ceil((full * QUARTER_PCT) / 100);
    expect([hitpoints(sim, mine), hitpoints(sim, theirs), hitpoints(sim, shielded)]).toEqual([
      full - 10 - quarter,
      full - quarter,
      full,
    ]);
  });

  it('kills a person it drains, counted among his seat’s losses and nobody’s kills', () => {
    const sim = soldiers();
    run(sim, damagePeople(OWNER, 100, true));
    sim.step();
    expect(sim.world.isAlive(stamped(sim, SHIELDED))).toBe(true);
    expect(playerTally(sim.world, OWNER)).toMatchObject({ humansDied: 1, soldiersDied: 1, humansKilled: 0 });
    expect(playerTally(sim.world, OTHER_SEAT).humansKilled).toBe(0);
  });
});

describe('damagePeople', () => {
  it('wounds the members of the group alone, sparing an invulnerable one', () => {
    const sim = soldiers();
    const [mine, theirs] = [GROUP, STRANGER].map((id) => stamped(sim, id));
    if (mine === undefined || theirs === undefined) throw new Error('unplaced');
    const full = hitpoints(sim, mine);
    run(sim, { opcode: 'DamageHumans', humanId: GROUP, amount: QUARTER_PCT, percent: true });
    run(sim, { opcode: 'DamageHumans', humanId: SHIELDED, amount: 10 });
    expect([hitpoints(sim, mine), hitpoints(sim, theirs), hitpoints(sim, stamped(sim, SHIELDED))]).toEqual([
      full - Math.ceil((full * QUARTER_PCT) / 100),
      full,
      full,
    ]);
  });
});

describe('killPeople', () => {
  /** Hexes east of the point, outside its area. */
  const FAR = { hx: POINT.hx + 8, hy: POINT.hy };
  const kill = (wholeMap: boolean): MissionResultOp => ({
    opcode: 'KillHumans',
    humanId: GROUP,
    ...AREA,
    wholeMap,
  });

  it("kills the members in its area past a blow's guards, then the rest on the whole map, each leaving bones", () => {
    const sim = scriptedSim([], houseContent());
    spawn(sim, {
      player: OWNER,
      job: SOLDIER,
      missionId: GROUP,
      behaviourFlags: MISSION_BEHAVIOUR.INVULNERABLE,
    });
    spawn(sim, { player: OWNER, job: SOLDIER, missionId: GROUP });
    spawn(sim, { player: OWNER, missionId: GROUP });
    spawn(sim, { player: OWNER, job: SOLDIER, missionId: GROUP, at: FAR });
    spawn(sim, { player: OWNER, job: SOLDIER, missionId: STRANGER });
    sim.run(PLACED);
    const [shielded, carrier, child, far] = missionHumans(sim.world, GROUP);
    if (shielded === undefined || carrier === undefined || child === undefined || far === undefined)
      throw new Error('unplaced');
    sim.world.add(child, Age, { ticks: 0, asOf: null, stage: 'child' });
    run(sim, { opcode: 'EquipHumans', humanId: GROUP, good: HEALING_DRAUGHT });
    expect(sim.world.get(carrier, Equipment).misc.some((slot) => slot?.goodType === HEALING_DRAUGHT)).toBe(
      true,
    );
    run(sim, kill(false));
    sim.step();
    expect([shielded, carrier, child, far, stamped(sim, STRANGER)].map((e) => sim.world.isAlive(e))).toEqual([
      false,
      false,
      false,
      true,
      true,
    ]);
    expect(playerTally(sim.world, OWNER)).toMatchObject({ humansDied: 3, soldiersDied: 2, humansKilled: 0 });
    run(sim, kill(true));
    sim.step();
    expect(sim.world.isAlive(far)).toBe(false);
    expect(sim.world.count(BonePile)).toBe(4);
  });

  it('kills a member aboard a vehicle standing in its area, who leaves no bones', () => {
    const sim = scriptedSim([], houseContent());
    const cart = createVehicle(sim.world, ctxOf(sim), {
      vehicleType: HANDCART,
      tribe: VIKING,
      owner: OWNER,
      x: POINT.hx,
      y: POINT.hy,
    });
    if (cart === null) throw new Error('no cart');
    spawn(sim, { player: OWNER, job: SCOUT, missionId: GROUP, at: FAR });
    sim.run(PLACED);
    const rider = stamped(sim, GROUP);
    sim.enqueueSetup({ kind: 'attachToVehicle', entity: rider, vehicle: cart });
    sim.step();
    boardRider(sim.world, rider, cart);
    expect(sim.world.has(rider, Position)).toBe(false);
    run(sim, kill(false));
    sim.step();
    expect([sim.world.isAlive(rider), sim.world.isAlive(cart), sim.world.count(BonePile)]).toEqual([
      false,
      true,
      0,
    ]);
  });
});

describe('healPeopleInAreaBy and healPeople', () => {
  const WOUND = 300;
  const healInArea = (player: number, amount: number, beyondFull: boolean): MissionResultOp => ({
    opcode: 'HealHumansInAreaBy',
    player,
    ...AREA,
    amount,
    beyondFull,
  });

  it("heal the seat's people or every seat's by an amount, up to full", () => {
    const sim = soldiers();
    const [mine, theirs] = [GROUP, STRANGER].map((id) => stamped(sim, id));
    if (mine === undefined || theirs === undefined) throw new Error('unplaced');
    const full = hitpoints(sim, mine);
    for (const e of [mine, theirs]) sim.world.mut(e, Health).hitpoints = full - WOUND;
    run(sim, healInArea(OWNER, 100, false));
    expect([hitpoints(sim, mine), hitpoints(sim, theirs)]).toEqual([full - WOUND + 100, full - WOUND]);
    run(sim, healInArea(NAMED_SEAT_PLAYER, WOUND, false));
    expect([hitpoints(sim, mine), hitpoints(sim, theirs)]).toEqual([full, full]);
  });

  it('heal past full up to the blessed ceiling only when asked, and never take a surplus away', () => {
    const sim = soldiers();
    const mine = stamped(sim, GROUP);
    const { max } = sim.world.get(mine, Health);
    run(sim, { opcode: 'HealHumans', humanId: GROUP, amount: 100, percent: true, beyondFull: false });
    expect(hitpoints(sim, mine)).toBe(max);
    run(sim, { opcode: 'HealHumans', humanId: GROUP, amount: QUARTER_PCT, percent: true, beyondFull: true });
    const blessed = max + Math.ceil((max * QUARTER_PCT) / 100);
    expect(hitpoints(sim, mine)).toBe(blessed);
    run(sim, healInArea(OWNER, 1, false));
    expect(hitpoints(sim, mine)).toBe(blessed);
    run(sim, { opcode: 'HealHumans', humanId: GROUP, amount: max * 2, beyondFull: true });
    expect(hitpoints(sim, mine)).toBe(blessedHitpointCeiling(max));
  });
});

describe('damageBuildingsInArea in percent', () => {
  it('takes a share of the full pool rounded up, so four quarters raze a house', () => {
    const { sim, house: target } = house();
    sim.world.mut(target, Health).max = ODD_POOL;
    sim.world.mut(target, Health).hitpoints = ODD_POOL;
    const quarter: MissionResultOp = {
      opcode: 'RemoveHPsOfHousesInArea',
      player: OWNER,
      ...AREA,
      amount: QUARTER_PCT,
      percent: true,
    };
    run(sim, quarter);
    expect(hitpoints(sim, target)).toBe(ODD_POOL - Math.ceil((ODD_POOL * QUARTER_PCT) / 100));
    for (let hit = 1; hit < 4; hit++) run(sim, quarter);
    sim.step();
    expect([...sim.world.query(Building)].filter((e) => sim.world.has(e, Owner))).toHaveLength(0);
  });
});

describe('repairBuildings', () => {
  it('gives hit points up to full, in points or a share, and drops the repair mark once full', () => {
    const { sim, house: target } = house();
    const { max } = sim.world.get(target, Health);
    run(sim, { opcode: 'SetHousesHitpoints', objectId: GROUP, amount: 10 });
    expect(sim.world.has(target, Damaged)).toBe(true);
    run(sim, { opcode: 'RepairHouses', objectId: GROUP, amount: 1, percent: true });
    expect(hitpoints(sim, target)).toBe(10 + Math.ceil(max / 100));
    run(sim, { opcode: 'RepairHouses', objectId: GROUP, amount: max * 2 });
    expect(hitpoints(sim, target)).toBe(max);
    expect(sim.world.has(target, Damaged)).toBe(false);
  });

  it('leaves a foundation still rising to its build', () => {
    const { sim, house: site } = house(HUT, true);
    const before = hitpoints(sim, site);
    run(sim, { opcode: 'RepairHouses', objectId: GROUP, amount: 50 });
    run(sim, { opcode: 'SetHousesHitpoints', objectId: GROUP, amount: 1 });
    expect(hitpoints(sim, site)).toBe(before);
  });
});

describe('setBuildingHitpoints and setVehicleHitpoints', () => {
  it('set a value never above full nor below 1, a share rounded down', () => {
    const { sim, house: target } = house();
    const { max } = sim.world.get(target, Health);
    run(sim, { opcode: 'SetHousesHitpoints', objectId: GROUP, amount: 0 });
    expect(hitpoints(sim, target)).toBe(1);
    run(sim, { opcode: 'SetHousesHitpoints', objectId: GROUP, amount: 75, percent: true });
    expect(hitpoints(sim, target)).toBe(Math.floor((max * 75) / 100));
    run(sim, { opcode: 'SetHousesHitpoints', objectId: GROUP, amount: max + 1 });
    expect(hitpoints(sim, target)).toBe(max);

    const cart = createVehicle(sim.world, ctxOf(sim), {
      vehicleType: HANDCART,
      tribe: VIKING,
      owner: OWNER,
      x: POINT.hx + 4,
      y: POINT.hy,
      missionId: GROUP,
    });
    if (cart === null) throw new Error('no cart');
    const pool = sim.world.get(cart, Health).max;
    run(sim, { opcode: 'SetVehiclesHitpoints', vehicleId: GROUP, amount: 50, percent: true });
    expect(hitpoints(sim, cart)).toBe(Math.floor(pool / 2));
  });
});
