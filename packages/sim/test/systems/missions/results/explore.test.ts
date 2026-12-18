import { INT32_MAX, NAMED_SEAT_PLAYER, parseContentSet } from '@open-northland/data';
import { describe, expect, it } from 'vitest';
import {
  addTimedReveal,
  FOG_MODE,
  type FogMode,
  MAX_PLAYERS,
  Position,
  Rider,
  sightLimitsOf,
  timedRevealsOf,
} from '../../../../src/components/index.js';
import { TICKS_PER_SECOND } from '../../../../src/core/loop.js';
import type { Simulation } from '../../../../src/index.js';
import { type HalfCellNode, positionOfNode } from '../../../../src/nav/halfcell.js';
import {
  type MissionDefinition,
  type MissionGoalOp,
  type MissionResultOp,
  SUCCESSFUL_IF,
} from '../../../../src/systems/missions/index.js';
import { boardRider, createVehicle } from '../../../../src/systems/vehicles/index.js';
import { exploreAround, FOG_STATE, VISION_CADENCE_TICKS } from '../../../../src/systems/vision/index.js';
import { allyVision } from '../../../fixtures/allies.js';
import { placing } from '../../../fixtures/buildings.js';
import { withLooks } from '../../../fixtures/content/looks.js';
import { testContent } from '../../../fixtures/content.js';
import { ctxOf } from '../../../fixtures/context.js';
import { grassNodeMap } from '../../../fixtures/terrain.js';
import {
  failedResultsNow,
  firingMission,
  firingSim,
  goalMission,
  goalSim,
  HEADQUARTERS,
  holds,
  LOAD_PASS,
  loadPassAfter,
  MAP_NODES,
  missionSim,
  PASS_TICKS,
  POINT,
  roundTrip,
  runLoadPass,
  scriptedSim,
  spawn,
  stamped,
  VIKING,
  WILD,
  WOLF,
} from '../support.js';

/**
 * The reveal a script grants and the goals that ask whether a player has explored a point. Fog is
 * off by default, where everything reads explored; under every other mode a reveal shows as fully as
 * ground an own eye covers, and keeps showing.
 */

const OWNER = 0;
const RIVAL = 1;
const MARK = 7;
const RANGE = 4;
/** A slot above the sim's players: the original explores nothing for it and holds its goals outright. */
const BEYOND_SLOTS = MAX_PLAYERS;
/** The fixture handcart and the idle scout job the embark tests ride. */
const HANDCART = 1;
const SCOUT = 27;
const LAST_NODE = MAP_NODES - 1;
/** Beyond a civilian's eye and beyond the scripted reveal alike. */
const FAR_EAST = { hx: POINT.hx + 24, hy: POINT.hy };
const NEAR_EAST = { hx: POINT.hx + 4, hy: POINT.hy };
/** Nodes at hexagon distance 4 and 6 along the row: the reveal's rim and the first cell past it. */
const ON_RIM = { hx: POINT.hx + RANGE, hy: POINT.hy };
const PAST_RIM = { hx: POINT.hx + RANGE + 2, hy: POINT.hy };
const BELOW_RIM = { hx: POINT.hx, hy: POINT.hy + RANGE + 2 };
/** The tick the fixture's spawns land and the fog mode takes effect; the script is enabled after it. */
const FOG_SETTLED = 1;

function explore(player: number, point: HalfCellNode, range: number, wholeMap = false): MissionResultOp {
  return { opcode: 'ExploreArea', player, point, range, wholeMap };
}

/** A reveal of the whole map, which names no point of its own. */
const exploreAll = (player: number): MissionResultOp => explore(player, { hx: 0, hy: 0 }, 0, true);

/** A scripted world under `mode` whose load pass has run once the fog was stamped, as a map's does;
 *  `setup` enqueues the fixture that stands before it. */
function underFog(
  missions: readonly MissionDefinition[],
  mode: FogMode,
  setup?: (sim: Simulation) => void,
): Simulation {
  const sim = scriptedSim(missions);
  sim.enqueueSetup({ kind: 'setFogMode', mode });
  setup?.(sim);
  loadPassAfter(sim, FOG_SETTLED);
  return sim;
}

function revealing(results: readonly MissionResultOp[], mode: FogMode, setup?: (sim: Simulation) => void) {
  return underFog([firingMission(results)], mode, setup);
}

function asking(goal: MissionGoalOp, mode: FogMode, setup?: (sim: Simulation) => void): Simulation {
  return underFog([goalMission(goal)], mode, setup);
}

function cellState(sim: Simulation, player: number, at: HalfCellNode): number {
  if (sim.fog === undefined) throw new Error('mapless sim');
  return sim.fog.stateAt(player, at.hx >> 1, at.hy >> 1);
}

function houseAt(sim: Simulation, owner: number, at: HalfCellNode, missionId: number): void {
  sim.enqueueSetup({
    kind: 'placeBuilding',
    ...placing(sim.content, HEADQUARTERS, VIKING),
    x: at.hx,
    y: at.hy,
    owner,
    force: true,
    missionId,
  });
}

describe('ExploreArea', () => {
  it('reveals the hexagon around the point for the named player alone, as fully as an own eye', () => {
    const sim = revealing([explore(OWNER, POINT, RANGE)], FOG_MODE.CLASSIC);
    expect(cellState(sim, OWNER, POINT)).toBe(FOG_STATE.VISIBLE);
    expect(cellState(sim, OWNER, ON_RIM)).toBe(FOG_STATE.VISIBLE);
    expect(cellState(sim, OWNER, PAST_RIM)).toBe(FOG_STATE.UNEXPLORED);
    expect(cellState(sim, OWNER, BELOW_RIM)).toBe(FOG_STATE.UNEXPLORED);
    expect(sim.fog?.tryMaskFor(RIVAL)).toBeUndefined();
  });

  it('reveals an area without a range as its centre, not as the whole map', () => {
    const sim = revealing([explore(OWNER, POINT, 0)], FOG_MODE.CLASSIC);
    expect(cellState(sim, OWNER, POINT)).toBe(FOG_STATE.VISIBLE);
    expect(cellState(sim, OWNER, { hx: LAST_NODE, hy: LAST_NODE })).toBe(FOG_STATE.UNEXPLORED);
  });

  it('keeps the reveal in sight across later rebuilds, with no eye of the player near', () => {
    const sim = revealing([explore(OWNER, POINT, RANGE)], FOG_MODE.CLASSIC, (s) =>
      spawn(s, { player: OWNER, at: FAR_EAST }),
    );
    sim.run(2 * VISION_CADENCE_TICKS);
    expect(cellState(sim, OWNER, POINT)).toBe(FOG_STATE.VISIBLE);
    expect(sim.checkInvariants()).toEqual([]);
  });

  it('a line that says the whole map reveals all of it', () => {
    const sim = revealing([exploreAll(OWNER)], FOG_MODE.CLASSIC);
    expect(cellState(sim, OWNER, { hx: 0, hy: 0 })).toBe(FOG_STATE.VISIBLE);
    expect(cellState(sim, OWNER, { hx: LAST_NODE, hy: LAST_NODE })).toBe(FOG_STATE.VISIBLE);
  });

  it('a whole-map reveal stays in sight under fog of war as well', () => {
    const sim = revealing([exploreAll(OWNER)], FOG_MODE.RECON_FOG_OF_WAR, (s) =>
      spawn(s, { player: OWNER, at: FAR_EAST }),
    );
    sim.run(2 * VISION_CADENCE_TICKS);
    expect(cellState(sim, OWNER, { hx: 0, hy: 0 })).toBe(FOG_STATE.VISIBLE);
    expect(cellState(sim, OWNER, { hx: LAST_NODE, hy: LAST_NODE })).toBe(FOG_STATE.VISIBLE);
    expect(sim.checkInvariants()).toEqual([]);
  });

  it('a range no lattice distance exceeds reveals the whole map too', () => {
    const sim = revealing([explore(OWNER, POINT, 4 * MAP_NODES)], FOG_MODE.CLASSIC);
    expect(cellState(sim, OWNER, { hx: 0, hy: 0 })).toBe(FOG_STATE.VISIBLE);
    expect(cellState(sim, OWNER, { hx: LAST_NODE, hy: LAST_NODE })).toBe(FOG_STATE.VISIBLE);
    expect(sim.checkInvariants()).toEqual([]);
  });

  it("reveals for every player sharing the named player's vision", () => {
    const sim = revealing([explore(OWNER, POINT, RANGE)], FOG_MODE.CLASSIC, (s) =>
      allyVision(s, OWNER, RIVAL),
    );
    expect(cellState(sim, RIVAL, ON_RIM)).toBe(FOG_STATE.VISIBLE);
  });

  it('keeps the reveal in sight under fog of war, where every later rebuild lowers what no eye covers', () => {
    const sim = revealing([explore(OWNER, POINT, RANGE)], FOG_MODE.RECON_FOG_OF_WAR, (s) =>
      spawn(s, { player: OWNER, at: FAR_EAST }),
    );
    sim.run(2 * VISION_CADENCE_TICKS);
    expect(cellState(sim, OWNER, POINT)).toBe(FOG_STATE.VISIBLE);
    expect(cellState(sim, OWNER, ON_RIM)).toBe(FOG_STATE.VISIBLE);
    expect(cellState(sim, OWNER, PAST_RIM)).toBe(FOG_STATE.UNEXPLORED);
    expect(sim.checkInvariants()).toEqual([]);
  });

  it('writes nothing with fog off, where everything shows already', () => {
    const sim = firingSim([explore(OWNER, POINT, RANGE)]);
    sim.run(LOAD_PASS);
    expect(sim.fog?.tryMaskFor(OWNER)).toBeUndefined();
  });

  it('carries the reveal through the save round trip, past the rebuilds that follow', () => {
    for (const mode of [
      FOG_MODE.CLASSIC,
      FOG_MODE.CLASSIC_FOG_OF_WAR,
      FOG_MODE.RECON,
      FOG_MODE.RECON_FOG_OF_WAR,
    ]) {
      const sim = revealing([explore(OWNER, POINT, RANGE)], mode);
      const restored = roundTrip(sim);
      restored.run(2 * VISION_CADENCE_TICKS);
      expect(cellState(restored, OWNER, ON_RIM)).toBe(FOG_STATE.VISIBLE);
    }
  });

  it('reports a slot the sim keeps no fog for', () => {
    const sim = revealing([explore(WILD, POINT, RANGE)], FOG_MODE.CLASSIC);
    expect(failedResultsNow(sim)).toEqual(['ExploreArea']);
  });
});

describe('ExploreAreaFor', () => {
  const SECONDS = 4;
  const SHOWN_TICKS = SECONDS * TICKS_PER_SECOND;
  const showFor = (player: number, seconds = SECONDS, range = RANGE): MissionResultOp => ({
    opcode: 'ExploreAreaFor',
    player,
    point: POINT,
    range,
    seconds,
  });
  const farEye = (s: Simulation) => spawn(s, { player: OWNER, at: FAR_EAST });

  it('shows the hexagon under fog of war for its seconds, then leaves it explored', () => {
    const sim = revealing([showFor(OWNER)], FOG_MODE.CLASSIC_FOG_OF_WAR, farEye);
    expect(cellState(sim, OWNER, ON_RIM)).toBe(FOG_STATE.VISIBLE);
    sim.run(SHOWN_TICKS - 2 * VISION_CADENCE_TICKS);
    expect(cellState(sim, OWNER, POINT)).toBe(FOG_STATE.VISIBLE);
    expect(cellState(sim, OWNER, ON_RIM)).toBe(FOG_STATE.VISIBLE);
    expect(cellState(sim, OWNER, PAST_RIM)).toBe(FOG_STATE.UNEXPLORED);
    sim.run(3 * VISION_CADENCE_TICKS);
    expect(cellState(sim, OWNER, POINT)).toBe(FOG_STATE.EXPLORED);
    expect(cellState(sim, OWNER, ON_RIM)).toBe(FOG_STATE.EXPLORED);
    expect(sim.checkInvariants()).toEqual([]);
  });

  it('stays in sight without fog of war, where nothing once seen falls back', () => {
    const sim = revealing([showFor(OWNER)], FOG_MODE.CLASSIC, farEye);
    sim.run(SHOWN_TICKS + 2 * VISION_CADENCE_TICKS);
    expect(cellState(sim, OWNER, ON_RIM)).toBe(FOG_STATE.VISIBLE);
  });

  it('leaves a lasting reveal of the same ground in sight when it runs out', () => {
    const sim = revealing([explore(OWNER, POINT, RANGE), showFor(OWNER)], FOG_MODE.RECON_FOG_OF_WAR, farEye);
    sim.run(SHOWN_TICKS + 2 * VISION_CADENCE_TICKS);
    expect(cellState(sim, OWNER, ON_RIM)).toBe(FOG_STATE.VISIBLE);
  });

  it('shows the whole map for a range no lattice distance exceeds, as a whole-map area has', () => {
    const sim = revealing([showFor(OWNER, SECONDS, INT32_MAX)], FOG_MODE.CLASSIC_FOG_OF_WAR, farEye);
    expect(cellState(sim, OWNER, { hx: 0, hy: 0 })).toBe(FOG_STATE.VISIBLE);
    expect(cellState(sim, OWNER, { hx: LAST_NODE, hy: LAST_NODE })).toBe(FOG_STATE.VISIBLE);
    sim.run(SHOWN_TICKS + 2 * VISION_CADENCE_TICKS);
    expect(cellState(sim, OWNER, { hx: 0, hy: LAST_NODE })).toBe(FOG_STATE.EXPLORED);
    expect(sim.checkInvariants()).toEqual([]);
  });

  it('carries a running reveal of the same area on to the later end when the line runs again', () => {
    const sim = revealing([showFor(OWNER), showFor(OWNER)], FOG_MODE.CLASSIC_FOG_OF_WAR, farEye);
    const [held] = timedRevealsOf(sim.world);
    if (held === undefined) throw new Error('no reveal running');
    addTimedReveal(sim.world, { ...held, untilTick: held.untilTick + SHOWN_TICKS });
    addTimedReveal(sim.world, { ...held, untilTick: held.untilTick - 1 });
    expect(timedRevealsOf(sim.world)).toEqual([{ ...held, untilTick: held.untilTick + SHOWN_TICKS }]);
  });

  it("shows for every player sharing the named player's vision", () => {
    const sim = revealing([showFor(OWNER)], FOG_MODE.CLASSIC_FOG_OF_WAR, (s) => {
      farEye(s);
      allyVision(s, OWNER, RIVAL);
    });
    sim.run(VISION_CADENCE_TICKS);
    expect(cellState(sim, RIVAL, ON_RIM)).toBe(FOG_STATE.VISIBLE);
  });

  it('carries a running reveal through the save round trip and lets it run out after', () => {
    const sim = revealing([showFor(OWNER)], FOG_MODE.CLASSIC_FOG_OF_WAR, farEye);
    const restored = roundTrip(sim);
    restored.run(VISION_CADENCE_TICKS);
    expect(cellState(restored, OWNER, ON_RIM)).toBe(FOG_STATE.VISIBLE);
    restored.run(SHOWN_TICKS + VISION_CADENCE_TICKS);
    expect(cellState(restored, OWNER, ON_RIM)).toBe(FOG_STATE.EXPLORED);
  });

  it('shows nothing for no seconds, and nothing with fog off', () => {
    const none = revealing([showFor(OWNER, 0)], FOG_MODE.CLASSIC_FOG_OF_WAR, farEye);
    expect(cellState(none, OWNER, ON_RIM)).toBe(FOG_STATE.UNEXPLORED);
    const off = firingSim([showFor(OWNER)]);
    off.run(LOAD_PASS);
    expect(off.fog?.tryMaskFor(OWNER)).toBeUndefined();
  });

  it('reports a slot the sim keeps no fog for', () => {
    const sim = revealing([showFor(WILD)], FOG_MODE.CLASSIC);
    expect(failedResultsNow(sim)).toEqual(['ExploreAreaFor']);
  });
});

describe('LimitSight', () => {
  /** Inside the civilian's own eye, and short of the rim the tests read. */
  const LIMIT = 2;
  const limit = (player: number, range?: number): MissionResultOp =>
    range === undefined ? { opcode: 'LimitSight', player } : { opcode: 'LimitSight', player, range };
  const eyeAtPoint = (s: Simulation) => spawn(s, { player: OWNER, at: POINT });

  it('shrinks the eyes of the seat under fog of war: ground past the limit falls back to explored', () => {
    const sim = revealing([limit(OWNER, LIMIT)], FOG_MODE.CLASSIC_FOG_OF_WAR, eyeAtPoint);
    sim.run(VISION_CADENCE_TICKS);
    expect(cellState(sim, OWNER, POINT)).toBe(FOG_STATE.VISIBLE);
    expect(cellState(sim, OWNER, PAST_RIM)).toBe(FOG_STATE.EXPLORED);
    expect(sim.checkInvariants()).toEqual([]);
  });

  it('limits every seat for player 20, and a line without a range gives a seat its own sight back', () => {
    const sim = revealing([limit(NAMED_SEAT_PLAYER, LIMIT), limit(OWNER)], FOG_MODE.CLASSIC);
    const others = Array.from({ length: MAX_PLAYERS }, (_, player) => player).filter((p) => p !== OWNER);
    expect(sightLimitsOf(sim.world)).toEqual(others.map((player) => ({ player, range: LIMIT })));
  });

  it('keeps the limits through the save round trip, a look before the next fog refresh included', () => {
    const sim = revealing([limit(OWNER, LIMIT)], FOG_MODE.CLASSIC_FOG_OF_WAR, eyeAtPoint);
    sim.run(VISION_CADENCE_TICKS);
    const restored = roundTrip(sim);
    const far = positionOfNode(FAR_EAST.hx, FAR_EAST.hy);
    for (const run of [sim, restored]) exploreAround(run.world, run.fog, OWNER, far, RANGE);
    expect(restored.hashState()).toBe(sim.hashState());
    restored.run(VISION_CADENCE_TICKS);
    expect(sightLimitsOf(restored.world)).toEqual([{ player: OWNER, range: LIMIT }]);
    expect(cellState(restored, OWNER, PAST_RIM)).toBe(FOG_STATE.EXPLORED);
  });

  it('reports a slot outside the table', () => {
    const sim = revealing([limit(BEYOND_SLOTS + 1, LIMIT)], FOG_MODE.CLASSIC);
    expect(failedResultsNow(sim)).toEqual(['LimitSight']);
  });
});

describe('FindPos', () => {
  const at = (player: number, point: HalfCellNode): MissionGoalOp => ({ opcode: 'FindPos', player, point });

  it('holds with fog off', () => {
    const sim = goalSim(at(OWNER, FAR_EAST));
    sim.run(LOAD_PASS);
    expect(holds(sim)).toBe(true);
  });

  it("under fog holds for a point the player's eye reached and not for one beyond it", () => {
    const near = asking(at(OWNER, NEAR_EAST), FOG_MODE.CLASSIC, (s) => spawn(s, { player: OWNER }));
    expect(holds(near)).toBe(true);

    const far = asking(at(OWNER, FAR_EAST), FOG_MODE.CLASSIC, (s) => spawn(s, { player: OWNER }));
    expect(holds(far)).toBe(false);
  });

  it('holds for a scripted reveal', () => {
    const sim = underFog(
      [goalMission(at(OWNER, ON_RIM)), firingMission([explore(OWNER, POINT, RANGE)])],
      FOG_MODE.CLASSIC,
    );
    expect(holds(sim)).toBe(false); // judged before the reveal in the same pass
    sim.run(PASS_TICKS);
    expect(holds(sim)).toBe(true);
  });

  it("holds for a slot above the sim's players whatever the fog", () => {
    const sim = asking(at(BEYOND_SLOTS, FAR_EAST), FOG_MODE.CLASSIC);
    expect(holds(sim)).toBe(true);
  });

  it('knows the terrain from the start on a RECON map', () => {
    const sim = asking(at(OWNER, FAR_EAST), FOG_MODE.RECON_FOG_OF_WAR);
    expect(holds(sim)).toBe(true);
  });
});

describe('FindHumans, FindHouses and FindAnimals', () => {
  it('hold when something stamped with the id stands on a point the player explored', () => {
    const humans = asking({ opcode: 'FindHumans', player: OWNER, humanId: MARK }, FOG_MODE.CLASSIC, (s) => {
      spawn(s, { player: OWNER });
      spawn(s, { player: RIVAL, at: NEAR_EAST, missionId: MARK });
    });
    expect(holds(humans)).toBe(true);

    const houses = asking({ opcode: 'FindHouses', player: OWNER, objectId: MARK }, FOG_MODE.CLASSIC, (s) => {
      spawn(s, { player: OWNER });
      houseAt(s, RIVAL, NEAR_EAST, MARK);
    });
    expect(holds(houses)).toBe(true);

    const animals = asking(
      { opcode: 'FindAnimals', player: OWNER, objectId: MARK },
      FOG_MODE.CLASSIC,
      (s) => {
        spawn(s, { player: OWNER });
        s.enqueueSetup({
          kind: 'spawnAnimalHerd',
          tribe: WOLF,
          x: NEAR_EAST.hx,
          y: NEAR_EAST.hy,
          count: 1,
          missionId: MARK,
        });
      },
    );
    expect(holds(animals)).toBe(true);
  });

  it('hold nowhere for a stamped human beyond every eye', () => {
    const sim = asking({ opcode: 'FindHumans', player: OWNER, humanId: MARK }, FOG_MODE.CLASSIC, (s) => {
      spawn(s, { player: OWNER });
      spawn(s, { player: RIVAL, at: FAR_EAST, missionId: MARK });
    });
    expect(holds(sim)).toBe(false);
  });

  it("hold for a slot above the sim's players once anything carries the id, wherever it stands", () => {
    const sim = asking({ opcode: 'FindHumans', player: BEYOND_SLOTS, humanId: MARK }, FOG_MODE.CLASSIC, (s) =>
      spawn(s, { player: RIVAL, at: FAR_EAST, missionId: MARK }),
    );
    expect(holds(sim)).toBe(true);
  });

  it('hold nowhere when nothing carries the id, even for such a slot', () => {
    const sim = goalSim({ opcode: 'FindHumans', player: BEYOND_SLOTS, humanId: MARK });
    sim.run(LOAD_PASS);
    expect(holds(sim)).toBe(false);
  });

  it('finds an embarked human where its carrier stands', () => {
    // Boarded before the script's first pass, so the aboard state itself is what the pass judges.
    const sim = scriptedSim([goalMission({ opcode: 'FindHumans', player: OWNER, humanId: MARK })]);
    const vehicle = createVehicle(sim.world, ctxOf(sim), {
      vehicleType: HANDCART,
      x: POINT.hx,
      y: POINT.hy,
      tribe: VIKING,
      owner: OWNER,
    });
    if (vehicle === null) throw new Error('fixture cart missing');
    spawn(sim, { player: OWNER, job: SCOUT, missionId: MARK });
    sim.step();
    const human = stamped(sim, MARK);
    sim.enqueueSetup({ kind: 'attachToVehicle', entity: human, vehicle });
    sim.step();
    expect(sim.world.has(human, Rider)).toBe(true);
    boardRider(sim.world, human, vehicle);
    expect(sim.world.has(human, Position)).toBe(false); // aboard: no own position any more
    runLoadPass(sim);
    expect(holds(sim)).toBe(true); // the carrier's stand keeps the goal alive
  });

  it('keeps a none-rule hero watchdog quiet while its human rides', () => {
    // The shape of ZIMNA WOJNA's "Bjarni dead": rule none over `FindHumans`, so the mission fires the
    // moment the id's human stops standing on an explored point - aboard his own position is gone.
    const goal: MissionGoalOp = { opcode: 'FindHumans', player: OWNER, humanId: MARK };
    const watchdog = { ...goalMission(goal), successfullIf: SUCCESSFUL_IF.none };
    const sim = missionSim([watchdog]);
    const vehicle = createVehicle(sim.world, ctxOf(sim), {
      vehicleType: HANDCART,
      x: POINT.hx,
      y: POINT.hy,
      tribe: VIKING,
      owner: OWNER,
    });
    if (vehicle === null) throw new Error('fixture cart missing');
    spawn(sim, { player: OWNER, job: SCOUT, missionId: MARK });
    sim.run(LOAD_PASS);
    expect(holds(sim)).toBe(false); // standing: the goal holds, so the none-rule does not
    sim.enqueueSetup({ kind: 'attachToVehicle', entity: stamped(sim, MARK), vehicle });
    sim.step();
    boardRider(sim.world, stamped(sim, MARK), vehicle);
    sim.run(PASS_TICKS);
    expect(holds(sim)).toBe(false); // riding: still found at the carrier, the mission stays quiet
  });
});

describe('ExploreArea object areas', () => {
  it('reveals a foreign house build area when its anchor lies in the hexagon, and preserves it in a save', () => {
    const footprint = {
      blocked: [{ dx: 0, dy: 0 }],
      familyBody: [{ dx: 0, dy: 0 }],
      reserved: [
        { dx: 0, dy: 0 },
        { dx: 8, dy: 0 },
      ],
      workArea: [],
    };
    const base = testContent();
    const content = parseContentSet(
      withLooks({
        ...base,
        buildings: base.buildings.map((type) =>
          type.typeId === HEADQUARTERS ? { ...type, footprint } : type,
        ),
      }),
    );
    const sim = scriptedSim([firingMission([explore(OWNER, POINT, 1)])], content);
    sim.enqueueSetup({ kind: 'setFogMode', mode: FOG_MODE.CLASSIC });
    houseAt(sim, RIVAL, POINT, MARK);
    loadPassAfter(sim, FOG_SETTLED);
    const fringe = { hx: POINT.hx + 8, hy: POINT.hy };
    expect(cellState(sim, OWNER, fringe)).toBe(FOG_STATE.VISIBLE);
    expect(cellState(sim, OWNER, { hx: POINT.hx + 4, hy: POINT.hy })).toBe(FOG_STATE.UNEXPLORED);
    expect(cellState(roundTrip(sim), OWNER, fringe)).toBe(FOG_STATE.VISIBLE);
  });

  it.each([20, 21])('reveals a level-dependent landscape on anchor row %i without cascading', (hy) => {
    const point = { hx: 20 + (hy & 1), hy: hy + 1 };
    const map = {
      ...grassNodeMap(MAP_NODES, MAP_NODES),
      landscapes: {
        types: [
          {
            typeId: 900,
            walk: [],
            build: [],
            groups: [],
            blockAreas: {
              walk: [[0, -4, 1, 1] as [number, number, number, number]],
              build: [
                [0, 4, 1, 1],
                [2, 6, 1, 1],
              ] as [number, number, number, number][],
            },
          },
        ],
        placements: [
          { id: 1, typeId: 900, hx: 24, hy, level: 1 },
          { id: 2, typeId: 900, hx: 32, hy, level: 1 },
        ],
      },
    };
    const sim = scriptedSim([firingMission([explore(OWNER, point, 1)])], testContent(), map);
    sim.enqueueSetup({ kind: 'setFogMode', mode: FOG_MODE.CLASSIC });
    loadPassAfter(sim, FOG_SETTLED);
    expect(cellState(sim, OWNER, { hx: 28 + (hy & 1), hy: hy + 1 })).toBe(FOG_STATE.VISIBLE);
    expect(cellState(sim, OWNER, { hx: 30 + (hy & 1), hy: hy + 1 })).toBe(FOG_STATE.UNEXPLORED);
    expect(cellState(sim, OWNER, { hx: 36 + (hy & 1), hy: hy + 1 })).toBe(FOG_STATE.UNEXPLORED);
  });
});
