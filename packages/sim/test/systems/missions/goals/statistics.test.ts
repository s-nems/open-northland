import { KEEP_GROUP_NUMBER } from '@open-northland/data';
import { describe, expect, it } from 'vitest';
import { Building, missionRecords, playerTally, stampMissionId } from '../../../../src/components/index.js';
import { missionObjects, SUCCESSFUL_IF } from '../../../../src/systems/missions/index.js';
import { resolveCombatHit } from '../../../../src/systems/settlers/atomics/effects/combat/hit/resolution.js';
import { createVehicle } from '../../../../src/systems/vehicles/index.js';
import { placing } from '../../../fixtures/buildings.js';
import { ctxOf } from '../../../fixtures/context.js';
import {
  CARPENTER,
  goalMission,
  goalSim,
  HEADQUARTERS,
  HUT,
  holds,
  houseContent,
  kill,
  missionSim,
  PASS_TICKS,
  POINT,
  roundTrip,
  runLoadPass,
  SOLDIER,
  scriptedSim,
  spawn,
  stamped,
  VIKING,
  WOLF,
  WOODCUTTER,
} from '../support.js';

/**
 * The per-player war tallies and the goals that read them, beside the goals that count what a player
 * has standing. A script removal is deliberately invisible to every tally here.
 */

/** One tick in, a setup spawn stands with the id its line stamped. */
const SPAWNED = 1;
/** The fixture's cart and catapult vehicle types. */
const HANDCART = 1;
const CATAPULT = 5;
/** The groups what the counting goals count stands in before they count it. */
const PERSON_GROUP = 7;
const HOUSE_GROUP = 8;
const VEHICLE_GROUP = 9;

const NO_TALLY = { humansDied: 0, soldiersDied: 0, humansKilled: 0 };

describe('the death tallies', () => {
  it('counts a human against its owner, and a soldier under both counters', () => {
    const sim = goalSim({ opcode: 'True' });
    spawn(sim, { player: 2, missionId: 1 });
    spawn(sim, { player: 2, job: SOLDIER, missionId: 2 });
    sim.run(2);
    kill(sim, stamped(sim, 1));
    expect(playerTally(sim.world, 2)).toMatchObject({ ...NO_TALLY, humansDied: 1 });
    kill(sim, stamped(sim, 2));
    expect(playerTally(sim.world, 2)).toMatchObject({ ...NO_TALLY, humansDied: 2, soldiersDied: 1 });
  });

  it('counts nothing for a script removal', () => {
    const sim = missionSim([
      {
        successfullIf: SUCCESSFUL_IF.all,
        active: true,
        visible: false,
        goals: [],
        results: [{ opcode: 'RemoveHumans', humanId: 1 }],
      },
    ]);
    spawn(sim, { player: 2, missionId: 1 });
    sim.run(PASS_TICKS);
    expect(missionObjects(sim.world, 1)).toHaveLength(0);
    expect(playerTally(sim.world, 2)).toMatchObject(NO_TALLY);
  });

  it('credits a kill to the attacker`s owner and the death to the victim`s', () => {
    const sim = goalSim({ opcode: 'True' });
    spawn(sim, { player: 2, missionId: 1 });
    spawn(sim, { player: 3, missionId: 2, at: { hx: POINT.hx + 1, hy: POINT.hy } });
    sim.run(2);
    resolveCombatHit(
      sim.world,
      ctxOf(sim),
      stamped(sim, 2),
      stamped(sim, 1),
      { damage: 100000 },
      [],
      'melee',
    );
    expect(playerTally(sim.world, 3).humansKilled).toBe(1);
    expect(playerTally(sim.world, 2).humansKilled).toBe(0);
    sim.step();
    expect(playerTally(sim.world, 2).humansDied).toBe(1);
  });

  it('credits nothing for a felled animal', () => {
    const sim = goalSim({ opcode: 'True' });
    spawn(sim, { player: 2, missionId: 1 });
    sim.enqueueSetup({
      kind: 'spawnAnimalHerd',
      tribe: WOLF,
      x: POINT.hx + 2,
      y: POINT.hy,
      count: 1,
      missionId: 5,
    });
    sim.run(2);
    resolveCombatHit(
      sim.world,
      ctxOf(sim),
      stamped(sim, 1),
      stamped(sim, 5),
      { damage: 100000 },
      [],
      'melee',
    );
    sim.step();
    expect(playerTally(sim.world, 2)).toMatchObject(NO_TALLY);
  });
});

describe('the goals that read a tally', () => {
  it('holds once the player has lost the number of humans the goal names', () => {
    const sim = goalSim({ opcode: 'NumberOfHumansDied', player: 2, amount: 2 });
    spawn(sim, { player: 2, missionId: 1 });
    spawn(sim, { player: 2, missionId: 2 });
    sim.run(PASS_TICKS);
    expect(holds(sim)).toBe(false);
    kill(sim, stamped(sim, 1));
    sim.run(PASS_TICKS);
    expect(holds(sim)).toBe(false); // one short
    kill(sim, stamped(sim, 2));
    sim.run(PASS_TICKS);
    expect(holds(sim)).toBe(true);
  });

  it('counts soldiers apart from the rest of the fallen', () => {
    const sim = goalSim({ opcode: 'SoldiersDied', player: 2, amount: 1 });
    spawn(sim, { player: 2, missionId: 1 });
    spawn(sim, { player: 2, job: SOLDIER, missionId: 2 });
    sim.run(2);
    kill(sim, stamped(sim, 1));
    sim.run(PASS_TICKS);
    expect(holds(sim)).toBe(false); // a civilian death is not a soldier's
    kill(sim, stamped(sim, 2));
    sim.run(PASS_TICKS);
    expect(holds(sim)).toBe(true);
  });

  it('holds once the player has killed the number the goal names', () => {
    const sim = goalSim({ opcode: 'NumberOfHumansKilled', player: 3, amount: 1 });
    spawn(sim, { player: 2, missionId: 1 });
    spawn(sim, { player: 3, missionId: 2, at: { hx: POINT.hx + 1, hy: POINT.hy } });
    sim.run(PASS_TICKS);
    expect(holds(sim)).toBe(false);
    resolveCombatHit(
      sim.world,
      ctxOf(sim),
      stamped(sim, 2),
      stamped(sim, 1),
      { damage: 100000 },
      [],
      'melee',
    );
    sim.run(PASS_TICKS);
    expect(holds(sim)).toBe(true);
  });
});

describe('a tally counted since activation', () => {
  it('counts only what its rule saw since it was last switched on, across a save', () => {
    const sim = missionSim([
      {
        successfullIf: SUCCESSFUL_IF.all,
        active: false,
        visible: false,
        goals: [{ opcode: 'NumberOfHumansDied', player: 2, amount: 1, sinceActivation: true }],
        results: [],
      },
      // Switches the first rule on once human 1 is gone.
      {
        successfullIf: SUCCESSFUL_IF.all,
        active: true,
        visible: false,
        goals: [{ opcode: 'HumansDied', humanId: 1 }],
        results: [{ opcode: 'ActivateMission', missionIndex: 0 }],
      },
    ]);
    spawn(sim, { player: 2, missionId: 1 });
    spawn(sim, { player: 2, missionId: 2 });
    sim.run(PASS_TICKS);
    kill(sim, stamped(sim, 1));
    sim.run(PASS_TICKS);
    expect(missionRecords(sim.world)[0]).toMatchObject({ active: true, tallyBaselines: [1] });
    const restored = roundTrip(sim);
    restored.run(PASS_TICKS);
    expect(missionRecords(restored.world)[0]?.goalsHeld).toEqual([false]);
    kill(restored, stamped(restored, 2));
    restored.run(PASS_TICKS);
    expect(missionRecords(restored.world)[0]?.active).toBe(false);
  });
});

describe('the goals that count what is standing', () => {
  it('holds while the id names living humans and turns once they are gone', () => {
    const sim = goalSim({ opcode: 'HumansDied', humanId: 1 });
    spawn(sim, { player: 2, missionId: 1 });
    sim.run(PASS_TICKS);
    expect(holds(sim)).toBe(false);
    kill(sim, stamped(sim, 1));
    sim.run(PASS_TICKS);
    expect(holds(sim)).toBe(true);
  });

  it('tells a house from an animal carrying the same id', () => {
    const sim = goalSim({ opcode: 'AnimalsDied', objectId: 5 });
    sim.enqueueSetup({
      kind: 'placeBuilding',
      ...placing(sim.content, HEADQUARTERS, VIKING),
      x: POINT.hx,
      y: POINT.hy,
      owner: 2,
      missionId: 5,
    });
    sim.run(PASS_TICKS);
    // The id names a house only, so no animal carries it and the goal already holds.
    expect(holds(sim)).toBe(true);
  });

  it('counts a player`s whole population', () => {
    const sim = goalSim({ opcode: 'Population', player: 2, amount: 2 });
    spawn(sim, { player: 2 });
    sim.run(PASS_TICKS);
    expect(holds(sim)).toBe(false);
    spawn(sim, { player: 2 });
    sim.run(PASS_TICKS);
    expect(holds(sim)).toBe(true);
  });

  it('needs one match even for an amount of zero', () => {
    const empty = goalSim({ opcode: 'Population', player: 2, amount: 0 });
    empty.run(PASS_TICKS);
    expect(holds(empty)).toBe(false);
    const one = goalSim({ opcode: 'Population', player: 2, amount: 0 });
    spawn(one, { player: 2 });
    one.run(PASS_TICKS);
    expect(holds(one)).toBe(true);
    const soldiers = goalSim({ opcode: 'NumberOfSoldiers', player: 2, amount: 0 });
    spawn(soldiers, { player: 2 });
    soldiers.run(PASS_TICKS);
    expect(holds(soldiers)).toBe(false);
  });

  it('counts only the soldiers for NumberOfSoldiers', () => {
    const sim = goalSim({ opcode: 'NumberOfSoldiers', player: 2, amount: 1 });
    spawn(sim, { player: 2 });
    sim.run(PASS_TICKS);
    expect(holds(sim)).toBe(false);
    spawn(sim, { player: 2, job: SOLDIER });
    sim.run(PASS_TICKS);
    expect(holds(sim)).toBe(true);
  });

  it('reads the job of the humans an id names', () => {
    const sim = goalSim({ opcode: 'CheckHumanJob', humanId: 1, job: SOLDIER });
    spawn(sim, { player: 2, missionId: 1 });
    sim.run(PASS_TICKS);
    expect(holds(sim)).toBe(false);
    spawn(sim, { player: 2, job: SOLDIER, missionId: 1 });
    sim.run(PASS_TICKS);
    expect(holds(sim)).toBe(true);
  });

  it('counts the adults living in a finished home', () => {
    const sim = goalSim({ opcode: 'HumansWithHome', player: 2, amount: 1 }, houseContent());
    sim.enqueueSetup({
      kind: 'placeBuilding',
      ...placing(sim.content, HUT, VIKING),
      x: POINT.hx,
      y: POINT.hy,
      owner: 2,
    });
    // A job id outside the age classes: the fixture reuses ids 1..4 for adult trades.
    spawn(sim, { player: 2, job: SOLDIER, at: { hx: POINT.hx + 3, hy: POINT.hy } });
    sim.run(PASS_TICKS);
    expect(holds(sim)).toBe(false);
    spawn(sim, {
      player: 2,
      job: SOLDIER,
      at: { hx: POINT.hx + 4, hy: POINT.hy },
      home: { x: POINT.hx, y: POINT.hy },
    });
    sim.run(PASS_TICKS);
    expect(holds(sim)).toBe(true);
  });

  it('counts the humans posted to a workplace', () => {
    const sim = goalSim({ opcode: 'HumanAttachedToWorkHouse', player: 2, job: WOODCUTTER, amount: 1 });
    sim.enqueueSetup({
      kind: 'placeBuilding',
      ...placing(sim.content, HEADQUARTERS, VIKING),
      x: POINT.hx,
      y: POINT.hy,
      owner: 2,
    });
    spawn(sim, { player: 2, at: { hx: POINT.hx + 2, hy: POINT.hy } });
    sim.run(PASS_TICKS);
    expect(holds(sim)).toBe(false);
    spawn(sim, {
      player: 2,
      at: { hx: POINT.hx + 3, hy: POINT.hy },
      workplace: { x: POINT.hx, y: POINT.hy },
    });
    sim.run(PASS_TICKS);
    expect(holds(sim)).toBe(true);
  });
});

describe('the counting goals that tag what they counted', () => {
  it('stamps the goal`s id on every human it counted', () => {
    const sim = goalSim({ opcode: 'BuildHumans', player: 2, job: CARPENTER, amount: 2, humanId: 42 });
    spawn(sim, { player: 2, job: CARPENTER });
    spawn(sim, { player: 2, job: CARPENTER });
    spawn(sim, { player: 2, job: WOODCUTTER });
    sim.run(PASS_TICKS);
    expect(holds(sim)).toBe(true);
    expect(missionObjects(sim.world, 42)).toHaveLength(2);
  });

  it('leaves the people, houses and vehicles it counted in their groups when told to keep them', () => {
    const sim = scriptedSim([
      goalMission({
        opcode: 'BuildHumans',
        player: 2,
        job: CARPENTER,
        amount: 1,
        humanId: KEEP_GROUP_NUMBER,
      }),
      goalMission({
        opcode: 'BuildHouses',
        player: 2,
        houseType: HEADQUARTERS,
        amount: 1,
        objectId: KEEP_GROUP_NUMBER,
      }),
      goalMission({
        opcode: 'BuildVehicles',
        player: 2,
        vehicleType: HANDCART,
        amount: 1,
        vehicleId: KEEP_GROUP_NUMBER,
      }),
    ]);
    spawn(sim, { player: 2, job: CARPENTER, missionId: PERSON_GROUP });
    createVehicle(sim.world, ctxOf(sim), {
      vehicleType: HANDCART,
      tribe: VIKING,
      owner: 2,
      x: 12,
      y: 4,
      missionId: VEHICLE_GROUP,
    });
    sim.enqueueSetup({
      kind: 'placeBuilding',
      ...placing(sim.content, HEADQUARTERS, VIKING),
      x: POINT.hx + 4,
      y: POINT.hy,
      owner: 2,
    });
    sim.run(SPAWNED);
    for (const house of sim.world.query(Building)) stampMissionId(sim.world, house, HOUSE_GROUP);
    runLoadPass(sim);
    expect(missionRecords(sim.world).map((record) => record.evaluated)).toEqual([true, true, true]);
    expect(missionObjects(sim.world, KEEP_GROUP_NUMBER)).toHaveLength(0);
    for (const group of [PERSON_GROUP, HOUSE_GROUP, VEHICLE_GROUP])
      expect(missionObjects(sim.world, group)).toHaveLength(1);
  });

  it('clears the ids they carried when the goal names id 0', () => {
    const sim = scriptedSim([
      goalMission({ opcode: 'BuildHumans', player: 2, job: CARPENTER, amount: 1, humanId: 0 }),
    ]);
    spawn(sim, { player: 2, job: CARPENTER, missionId: 7 });
    sim.run(SPAWNED);
    expect(missionObjects(sim.world, 7)).toHaveLength(1);
    runLoadPass(sim);
    expect(holds(sim)).toBe(true);
    expect(missionObjects(sim.world, 7)).toHaveLength(0);
  });

  it('counts and stamps the player`s houses of the type', () => {
    const sim = goalSim({
      opcode: 'BuildHouses',
      player: 2,
      houseType: HEADQUARTERS,
      amount: 1,
      objectId: 43,
    });
    // Another player's house of the same type is not this player's.
    sim.enqueueSetup({
      kind: 'placeBuilding',
      ...placing(sim.content, HEADQUARTERS, VIKING),
      x: POINT.hx,
      y: POINT.hy,
      owner: 3,
    });
    sim.run(PASS_TICKS);
    expect(holds(sim)).toBe(false);
    sim.enqueueSetup({
      kind: 'placeBuilding',
      ...placing(sim.content, HEADQUARTERS, VIKING),
      x: POINT.hx + 4,
      y: POINT.hy,
      owner: 2,
    });
    sim.run(PASS_TICKS);
    expect(holds(sim)).toBe(true);
    expect(missionObjects(sim.world, 43)).toHaveLength(1);
  });

  it('counts and stamps the player`s vehicles of the type', () => {
    const sim = goalSim({
      opcode: 'BuildVehicles',
      player: 2,
      vehicleType: HANDCART,
      amount: 1,
      vehicleId: 44,
    });
    // Another player's cart, and this player's catapult, are not this player's carts.
    createVehicle(sim.world, ctxOf(sim), { vehicleType: HANDCART, tribe: VIKING, owner: 3, x: 4, y: 4 });
    createVehicle(sim.world, ctxOf(sim), { vehicleType: CATAPULT, tribe: VIKING, owner: 2, x: 8, y: 8 });
    sim.run(PASS_TICKS);
    expect(holds(sim)).toBe(false);
    createVehicle(sim.world, ctxOf(sim), { vehicleType: HANDCART, tribe: VIKING, owner: 2, x: 12, y: 4 });
    sim.run(PASS_TICKS);
    expect(holds(sim)).toBe(true);
    expect(missionObjects(sim.world, 44)).toHaveLength(1);
  });
});
