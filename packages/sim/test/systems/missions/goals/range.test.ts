import { UNTAGGED_GROUP_NUMBER } from '@open-northland/data';
import { describe, expect, it } from 'vitest';
import {
  missionRecords,
  Person as PersonComponent,
  Position,
  Rider,
} from '../../../../src/components/index.js';
import type { Simulation } from '../../../../src/index.js';
import { hexDistance, positionOfNode } from '../../../../src/nav/halfcell.js';
import type { MissionGoalOp } from '../../../../src/systems/missions/index.js';
import { SUCCESSFUL_IF } from '../../../../src/systems/missions/index.js';
import { boardRider, createVehicle } from '../../../../src/systems/vehicles/index.js';
import { placing } from '../../../fixtures/buildings.js';
import { ctxOf } from '../../../fixtures/context.js';
import {
  firingSim,
  goalMission,
  goalSim,
  HUT,
  HUT_LARGE,
  holds,
  houseContent,
  LOAD_PASS,
  missionSim,
  PASS_TICKS,
  POINT,
  SOLDIER,
  spawn,
  stamped,
  VIKING,
  WILD,
  WOLF,
  WOODCUTTER,
} from '../support.js';

/**
 * The goals that measure map-point distance. Each pair is one world where the goal holds and one
 * where it does not, judged on the load pass, where every setup placement stands where its line put it.
 */

const OWNER = 2;
const HANDCART = 1;
const CATAPULT = 5;
const CARRIER = 24;
const SCOUT = 27;
const HERE = 61;
const THERE = 62;
const AREA = 10;
const FAR = { hx: POINT.hx + 22, hy: POINT.hy };
const NEAR_POINT = { hx: POINT.hx + 4, hy: POINT.hy };

function judged(sim: Simulation): boolean {
  sim.run(LOAD_PASS);
  return holds(sim);
}

function houseAt(
  sim: Simulation,
  buildingType: number,
  at: { hx: number; hy: number },
  owner = OWNER,
  asSite = false,
): void {
  sim.enqueueSetup({
    kind: 'placeBuilding',
    ...placing(sim.content, buildingType, VIKING),
    x: at.hx,
    y: at.hy,
    owner,
    force: true,
    underConstruction: asSite,
  });
}

/** Never elapses, so the mission stays active and the next pass judges the boarded stand. */
const NEVER: MissionGoalOp = { opcode: 'TimeGone', seconds: 1_000_000 };

/** A human of `OWNER` carrying `HERE`, set down at `groundAt` and seated on the owner's vehicle standing
 *  at `cartAt`; `before` adds the rest of the world. Returns whether the first pass after boarding holds
 *  the goal. */
function heldAboard(
  goal: MissionGoalOp,
  cartAt: { hx: number; hy: number },
  groundAt: { hx: number; hy: number },
  {
    job = SCOUT,
    vehicleType = HANDCART,
    before,
  }: { job?: number; vehicleType?: number; before?: (sim: Simulation) => void } = {},
): boolean {
  const sim = missionSim([{ ...goalMission(goal), goals: [goal, NEVER] }], houseContent());
  const vehicle = createVehicle(sim.world, ctxOf(sim), {
    vehicleType,
    x: cartAt.hx,
    y: cartAt.hy,
    tribe: VIKING,
    owner: OWNER,
  });
  if (vehicle === null) throw new Error('setup: no cart');
  spawn(sim, { player: OWNER, missionId: HERE, job, at: groundAt });
  before?.(sim);
  sim.step();
  const rider = stamped(sim, HERE);
  sim.enqueueSetup({ kind: 'attachToVehicle', entity: rider, vehicle });
  sim.step();
  boardRider(sim.world, rider, vehicle);
  expect(sim.world.has(rider, Rider) && !sim.world.has(rider, Position)).toBe(true);
  sim.run(PASS_TICKS);
  return missionRecords(sim.world)[0]?.goalsHeld[0] === true;
}

describe('FindPosByHumans', () => {
  const goal: Extract<MissionGoalOp, { opcode: 'FindPosByHumans' }> = {
    opcode: 'FindPosByHumans',
    humanId: HERE,
    point: POINT,
    range: AREA,
  };

  it('holds while a human with the id is inside the area', () => {
    const sim = goalSim(goal);
    spawn(sim, { player: OWNER, missionId: HERE });
    expect(judged(sim)).toBe(true);
  });

  it('does not hold for one standing outside it', () => {
    const sim = goalSim(goal);
    spawn(sim, { player: OWNER, missionId: HERE, at: FAR });
    expect(judged(sim)).toBe(false);
  });

  it('does not hold for a human carrying no id', () => {
    const sim = goalSim(goal);
    spawn(sim, { player: OWNER });
    expect(judged(sim)).toBe(false);
  });

  describe('aboard a vehicle', () => {
    it('holds where the vehicle stands inside the area, boarded from outside', () => {
      expect(heldAboard(goal, POINT, FAR)).toBe(true);
    });

    it('does not hold where the vehicle stands outside, boarded from inside', () => {
      expect(heldAboard(goal, FAR, POINT)).toBe(false);
    });
  });

  it('does not hold for a human carrying another id', () => {
    const sim = goalSim(goal);
    spawn(sim, { player: OWNER, missionId: THERE });
    expect(judged(sim)).toBe(false);
  });

  describe('with id 0', () => {
    const anyone = { ...goal, humanId: 0 };

    it('holds for a human of any player carrying no id inside the area', () => {
      const sim = goalSim(anyone);
      spawn(sim, { player: OWNER + 1 });
      expect(judged(sim)).toBe(true);
    });

    it('does not hold for a numbered human inside it or an unnumbered one outside', () => {
      const sim = goalSim(anyone);
      spawn(sim, { player: OWNER, missionId: HERE });
      spawn(sim, { player: OWNER, at: FAR });
      expect(judged(sim)).toBe(false);
    });
  });
});

describe('the goal flag a range test writes', () => {
  /** Never elapses, so the mission holding this goal stays active and keeps re-checking the one
   *  under test instead of firing once and going quiet. */
  const NEVER: MissionGoalOp = { opcode: 'TimeGone', seconds: 1_000_000 };

  it('is rewritten every pass, so leaving the area clears it again', () => {
    const sim = missionSim([
      {
        successfullIf: SUCCESSFUL_IF.all,
        active: true,
        visible: false,
        goals: [{ opcode: 'FindPosByHumans', humanId: HERE, point: POINT, range: AREA }, NEVER],
        results: [],
      },
    ]);
    spawn(sim, { player: OWNER, missionId: HERE });
    sim.run(LOAD_PASS);
    expect(missionRecords(sim.world)[0]?.goalsHeld[0]).toBe(true);

    // Set down outside rather than walked out: the goal reads where the unit stands, and a walk order
    // is the planner's to keep or drop.
    const [walker] = [...sim.world.query(PersonComponent)];
    if (walker === undefined) throw new Error('no settler');
    const out = positionOfNode(FAR.hx, FAR.hy);
    const at = sim.world.mut(walker, Position);
    at.x = out.x;
    at.y = out.y;
    sim.run(PASS_TICKS); // the next pass reads the new stand
    expect(missionRecords(sim.world)[0]?.goalsHeld[0]).toBe(false);
  });
});

describe('FindPosByPlayersMapMoveable', () => {
  const goal: Extract<MissionGoalOp, { opcode: 'FindPosByPlayersMapMoveable' }> = {
    opcode: 'FindPosByPlayersMapMoveable',
    player: OWNER,
    point: POINT,
    range: AREA,
  };

  it('holds on any human of the player inside the area', () => {
    const sim = goalSim(goal);
    spawn(sim, { player: OWNER });
    expect(judged(sim)).toBe(true);
  });

  it('ignores another player’s', () => {
    const sim = goalSim(goal);
    spawn(sim, { player: OWNER + 1 });
    expect(judged(sim)).toBe(false);
  });
});

describe('FindHumansByHumans', () => {
  const goal: Extract<MissionGoalOp, { opcode: 'FindHumansByHumans' }> = {
    opcode: 'FindHumansByHumans',
    humanId: HERE,
    otherHumanId: THERE,
    range: AREA,
  };

  it('holds once the two groups are within range of each other', () => {
    const sim = goalSim(goal);
    spawn(sim, { player: OWNER, missionId: HERE });
    spawn(sim, { player: OWNER, missionId: THERE });
    expect(judged(sim)).toBe(true);
  });

  it('does not hold while they stand apart', () => {
    const sim = goalSim(goal);
    spawn(sim, { player: OWNER, missionId: HERE });
    spawn(sim, { player: OWNER, missionId: THERE, at: FAR });
    expect(judged(sim)).toBe(false);
  });

  it('finds a passenger where its cart stands', () => {
    const other = (sim: Simulation): void => spawn(sim, { player: OWNER, missionId: THERE });
    expect(heldAboard(goal, POINT, FAR, { before: other })).toBe(true);
    expect(heldAboard(goal, FAR, POINT, { before: other })).toBe(false);
  });
});

describe('FindHumansByHumans with the untagged on either side', () => {
  const sides = [
    { humanId: HERE, otherHumanId: UNTAGGED_GROUP_NUMBER },
    { humanId: UNTAGGED_GROUP_NUMBER, otherHumanId: HERE },
  ];

  it('holds for any human of any player without an id near the group, whichever side it is', () => {
    for (const side of sides) {
      const sim = goalSim({ opcode: 'FindHumansByHumans', ...side, range: AREA });
      spawn(sim, { player: OWNER, missionId: HERE });
      spawn(sim, { player: OWNER + 1, at: FAR });
      spawn(sim, { player: OWNER + 1, at: NEAR_POINT });
      expect(judged(sim)).toBe(true);
    }
  });

  it('does not hold while every human without an id stands apart', () => {
    for (const side of sides) {
      const sim = goalSim({ opcode: 'FindHumansByHumans', ...side, range: AREA });
      spawn(sim, { player: OWNER, missionId: HERE });
      spawn(sim, { player: OWNER + 1, at: FAR });
      expect(judged(sim)).toBe(false);
    }
  });
});

describe('FindHumansByPlayersMM', () => {
  const goal: Extract<MissionGoalOp, { opcode: 'FindHumansByPlayersMM' }> = {
    opcode: 'FindHumansByPlayersMM',
    humanId: HERE,
    player: OWNER + 1,
    range: AREA,
  };

  it('holds when the player’s human reaches the marked one', () => {
    const sim = goalSim(goal);
    spawn(sim, { player: OWNER, missionId: HERE });
    spawn(sim, { player: OWNER + 1 });
    expect(judged(sim)).toBe(true);
  });

  it('does not hold with nobody of that player near', () => {
    const sim = goalSim(goal);
    spawn(sim, { player: OWNER, missionId: HERE });
    spawn(sim, { player: OWNER + 1, at: FAR });
    expect(judged(sim)).toBe(false);
  });

  it('with id 0 holds for the player reaching any human without an id', () => {
    const untagged = { ...goal, humanId: UNTAGGED_GROUP_NUMBER };
    const near = goalSim(untagged);
    spawn(near, { player: OWNER, missionId: HERE, at: FAR });
    spawn(near, { player: OWNER, at: NEAR_POINT });
    // The player's own human carries an id, or it would be one of the untagged it has to reach.
    spawn(near, { player: OWNER + 1, missionId: THERE });
    expect(judged(near)).toBe(true);
    const apart = goalSim(untagged);
    spawn(apart, { player: OWNER, missionId: HERE });
    spawn(apart, { player: OWNER, at: FAR });
    spawn(apart, { player: OWNER + 1, missionId: THERE });
    expect(judged(apart)).toBe(false);
  });
});

describe('FindHousesByHumans', () => {
  const goal: Extract<MissionGoalOp, { opcode: 'FindHousesByHumans' }> = {
    opcode: 'FindHousesByHumans',
    humanId: HERE,
    objectId: THERE,
    range: AREA,
  };

  it('holds once a marked human stands by a marked house', () => {
    const sim = goalSim(goal, houseContent());
    spawn(sim, { player: OWNER, missionId: HERE });
    sim.enqueueSetup({
      kind: 'placeBuilding',
      ...placing(sim.content, HUT_LARGE, VIKING),
      x: POINT.hx,
      y: POINT.hy,
      owner: OWNER,
      missionId: THERE,
    });
    expect(judged(sim)).toBe(true);
  });

  it('does not hold with the house out of reach', () => {
    const sim = goalSim(goal, houseContent());
    spawn(sim, { player: OWNER, missionId: HERE });
    sim.enqueueSetup({
      kind: 'placeBuilding',
      ...placing(sim.content, HUT_LARGE, VIKING),
      x: FAR.hx,
      y: FAR.hy,
      owner: OWNER,
      missionId: THERE,
    });
    expect(judged(sim)).toBe(false);
  });

  it('finds a passenger where its cart stands', () => {
    const house = (sim: Simulation): void =>
      sim.enqueueSetup({
        kind: 'placeBuilding',
        ...placing(sim.content, HUT_LARGE, VIKING),
        x: NEAR_POINT.hx,
        y: NEAR_POINT.hy,
        owner: OWNER,
        missionId: THERE,
      });
    expect(heldAboard(goal, POINT, FAR, { before: house })).toBe(true);
    expect(heldAboard(goal, FAR, POINT, { before: house })).toBe(false);
  });
});

describe('FindHousesByPlayersMM', () => {
  /** The hexes between the unit at `NEAR_POINT` and the house at `POINT`: the goal's range boundary. */
  const apart = hexDistance(NEAR_POINT, POINT);
  const goal = (range: number): MissionGoalOp => ({
    opcode: 'FindHousesByPlayersMM',
    player: OWNER + 1,
    otherPlayer: OWNER,
    range,
  });

  function nearHouse(range: number, unitSeat: number, houseOwner = OWNER): boolean {
    const sim = goalSim(goal(range), houseContent());
    houseAt(sim, HUT_LARGE, POINT, houseOwner);
    spawn(sim, { player: unitSeat, at: NEAR_POINT });
    return judged(sim);
  }

  it('holds with a unit of the seat as far from a building of the owner as the range, not one hex more', () => {
    expect(nearHouse(apart, OWNER + 1)).toBe(true);
    expect(nearHouse(apart - 1, OWNER + 1)).toBe(false);
  });

  it('counts neither another seat’s unit nor a building of a seat other than the owner', () => {
    expect(nearHouse(apart, OWNER + 2)).toBe(false);
    expect(nearHouse(apart, OWNER + 1, OWNER + 2)).toBe(false);
  });

  it('counts the seat’s vehicle, and a passenger where its vehicle stands', () => {
    const aboard: MissionGoalOp = {
      opcode: 'FindHousesByPlayersMM',
      player: OWNER,
      otherPlayer: OWNER + 1,
      range: hexDistance(NEAR_POINT, POINT),
    };
    const house = (sim: Simulation): void => houseAt(sim, HUT_LARGE, NEAR_POINT, OWNER + 1);
    expect(heldAboard(aboard, POINT, FAR, { before: house })).toBe(true);
    expect(heldAboard(aboard, FAR, POINT, { before: house })).toBe(false);
  });
});

describe('the head-count goals near a point', () => {
  const soldiers: Extract<MissionGoalOp, { opcode: 'NumberOfSoldiersNearPos' }> = {
    opcode: 'NumberOfSoldiersNearPos',
    player: OWNER,
    point: POINT,
    range: AREA,
    amount: 2,
  };

  it('counts the player’s soldiers in the area', () => {
    const sim = goalSim(soldiers);
    spawn(sim, { player: OWNER, job: SOLDIER });
    spawn(sim, { player: OWNER, job: SOLDIER });
    expect(judged(sim)).toBe(true);
  });

  it('does not count a civilian toward them', () => {
    const sim = goalSim(soldiers);
    spawn(sim, { player: OWNER, job: SOLDIER });
    spawn(sim, { player: OWNER, job: WOODCUTTER });
    expect(judged(sim)).toBe(false);
  });

  it('counts civilians the other way round', () => {
    const sim = goalSim({
      opcode: 'NumberOfCivilainsNearPos',
      player: OWNER,
      point: POINT,
      range: AREA,
      amount: 1,
    });
    spawn(sim, { player: OWNER, job: WOODCUTTER });
    expect(judged(sim)).toBe(true);
  });

  it('leaves a soldier out of the civilian count', () => {
    const sim = goalSim({
      opcode: 'NumberOfCivilainsNearPos',
      player: OWNER,
      point: POINT,
      range: AREA,
      amount: 1,
    });
    spawn(sim, { player: OWNER, job: SOLDIER });
    expect(judged(sim)).toBe(false);
  });

  it('counts a soldier aboard the player’s catapult where the catapult stands', () => {
    const one = { ...soldiers, amount: 1 };
    const crew = { job: SOLDIER, vehicleType: CATAPULT };
    expect(heldAboard(one, POINT, FAR, crew)).toBe(true);
    expect(heldAboard(one, FAR, POINT, crew)).toBe(false);
  });

  it('counts a civilian aboard the other way round', () => {
    const civilians: MissionGoalOp = {
      opcode: 'NumberOfCivilainsNearPos',
      player: OWNER,
      point: POINT,
      range: AREA,
      amount: 1,
    };
    expect(heldAboard(civilians, POINT, FAR, { job: CARRIER })).toBe(true);
    expect(heldAboard(civilians, FAR, POINT, { job: CARRIER })).toBe(false);
    expect(heldAboard(civilians, POINT, FAR, { job: SOLDIER, vehicleType: CATAPULT })).toBe(false);
  });
});

describe('NumberOfHousesInArea', () => {
  const goal: Extract<MissionGoalOp, { opcode: 'NumberOfHousesInArea' }> = {
    opcode: 'NumberOfHousesInArea',
    player: OWNER,
    houseType: HUT_LARGE,
    amount: 1,
    point: POINT,
    range: AREA,
  };

  it('counts a finished house of the type', () => {
    const sim = goalSim(goal, houseContent());
    houseAt(sim, HUT_LARGE, POINT);
    expect(judged(sim)).toBe(true);
  });

  it('ignores an unfinished one', () => {
    const sim = goalSim({ ...goal, houseType: HUT }, houseContent());
    houseAt(sim, HUT, POINT, OWNER, true);
    expect(judged(sim)).toBe(false);
  });

  it('ignores another player’s', () => {
    const sim = goalSim(goal, houseContent());
    houseAt(sim, HUT_LARGE, POINT, OWNER + 1);
    expect(judged(sim)).toBe(false);
  });
});

describe('NumberOfAnimalsInArea', () => {
  const goal: Extract<MissionGoalOp, { opcode: 'NumberOfAnimalsInArea' }> = {
    opcode: 'NumberOfAnimalsInArea',
    player: WILD,
    tribe: WOLF,
    amount: 2,
    point: POINT,
    range: AREA,
  };

  function herd(sim: Simulation, count: number, at = POINT, owner?: number): void {
    sim.enqueueSetup({
      kind: 'spawnAnimalHerd',
      tribe: WOLF,
      x: at.hx,
      y: at.hy,
      count,
      ...(owner === undefined ? {} : { owner }),
    });
  }

  it('counts the wild herd standing in the area', () => {
    const sim = goalSim(goal);
    herd(sim, 2);
    expect(judged(sim)).toBe(true);
  });

  it('does not count a herd somebody owns as wild', () => {
    const sim = goalSim(goal);
    herd(sim, 2, POINT, OWNER);
    expect(judged(sim)).toBe(false);
  });

  it('does not count a herd outside the area', () => {
    const sim = goalSim(goal);
    herd(sim, 2, FAR);
    expect(judged(sim)).toBe(false);
  });

  it("an info line counts its reader's herd, or every enemy's but never the wild", () => {
    const rival = OWNER + 1;
    const line = {
      opcode: 'InfoCountAnimalsInArea',
      player: OWNER,
      stringId: 21,
      tribe: WOLF,
      point: POINT,
      range: AREA,
      extra: 0,
    } as const;
    const sim = firingSim([
      { ...line, index: 0 },
      { ...line, index: 1, counted: 'enemies' },
    ]);
    herd(sim, 1, POINT, OWNER);
    herd(sim, 2, POINT, rival);
    herd(sim, 3);
    herd(sim, 4, FAR, rival);
    sim.run(LOAD_PASS);
    expect(sim.infoLines(OWNER).map(({ count }) => count)).toEqual([1, 2]);
  });
});
