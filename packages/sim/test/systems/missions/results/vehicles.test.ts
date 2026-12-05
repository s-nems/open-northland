import { UNTAGGED_GROUP_NUMBER } from '@open-northland/data';
import { describe, expect, it } from 'vitest';
import {
  FOG_MODE,
  isAboardVehicle,
  MissionObjectId,
  MoveGoal,
  ownerOf,
  Person,
  PlayerOrder,
  Position,
  Rider,
  Settler,
  seatPassenger,
  Vehicle,
  VehicleDrive,
  VehicleStock,
  vehicleCommander,
  vehiclePassengers,
} from '../../../../src/components/index.js';
import type { Entity } from '../../../../src/ecs/world.js';
import { halfCellMapFromCells, type Simulation, type TerrainMap } from '../../../../src/index.js';
import { type HalfCellNode, hexDistance, nodeOfPosition } from '../../../../src/nav/halfcell.js';
import {
  buildingDoorwayNodes,
  dynamicBlockOverlay,
  vehicleFootprintNodes,
} from '../../../../src/systems/footprint/index.js';
import type { MissionGoalOp, MissionResultOp } from '../../../../src/systems/missions/index.js';
import {
  MISSION_EVALUATION_TICKS,
  missionObjects,
  SUCCESSFUL_IF,
} from '../../../../src/systems/missions/index.js';
import { boardRider, createVehicle } from '../../../../src/systems/vehicles/index.js';
import { placing } from '../../../fixtures/buildings.js';
import { testContent } from '../../../fixtures/content.js';
import { ctxOf } from '../../../fixtures/context.js';
import { grassNodeMap } from '../../../fixtures/terrain.js';
import {
  firingMission,
  firingSim,
  goalMission,
  goalSim,
  HUT,
  holds,
  houseContent,
  LOAD_PASS,
  loadPassAfter,
  MAP_NODES,
  missionSim,
  PASS_TICKS,
  POINT,
  runLoadPass,
  scriptedSim,
  spawn,
  VIKING,
} from '../support.js';

/**
 * The vehicle results and goals of docs/formats/VEHICLES.md "Map scripts" and MISSIONS.md: a scripted
 * spawn with its captain, the removals, the renumberings, the crew orders, the teleport's vehicle half,
 * and every goal that reads a vehicle's id, hold or place.
 */

const OWNER = 2;
const OTHER = 3;
const CART_ID = 40;
const OTHER_ID = 41;
const CREW_ID = 50;
const HANDCART = 1;
const CATAPULT = 5;
const SHIP_SMALL = 3;
const CARRIER = 24;
const TRADER = 25;
const SCOUT = 27;
const SOLDIER = 31;
const WOOD = 1;
const PLANK = 2;
const FAR = { hx: POINT.hx + 16, hy: POINT.hy };
const AREA = 4;
/** Long enough for a scout spawned a few nodes off to walk to a cart's door and step in. */
const BOARD_TICKS = 120;
/** One tick in, a setup attach has seated its rider; the script is enabled after it. */
const BOARDED = 1;
const MAP_CELLS = 16;
const GRASS = 0;
const WATER = 1;

function cart(
  sim: Simulation,
  spec: {
    at?: HalfCellNode;
    owner?: number;
    missionId?: number;
    type?: number;
    goods?: { good: number; amount: number }[];
  } = {},
): Entity {
  const at = spec.at ?? POINT;
  const e = createVehicle(sim.world, ctxOf(sim), {
    vehicleType: spec.type ?? HANDCART,
    x: at.hx,
    y: at.hy,
    tribe: VIKING,
    owner: spec.owner ?? OWNER,
    ...(spec.missionId !== undefined ? { missionId: spec.missionId } : {}),
    ...(spec.goods !== undefined ? { goods: spec.goods } : {}),
  });
  if (e === null) throw new Error('vehicle type not in the fixture');
  return e;
}

function vehicles(sim: Simulation): Entity[] {
  return [...sim.world.query(Vehicle)];
}

function nodeOf(sim: Simulation, e: Entity): HalfCellNode {
  const at = sim.world.get(e, Position);
  return nodeOfPosition(at.x, at.y);
}

/** The tick the fixture's placements land and the fog mode takes effect; the script is enabled after it. */
const FOG_SETTLED = 1;

function goalVerdict(goal: MissionGoalOp, arrange: (sim: Simulation) => void): boolean {
  const sim = scriptedSim([goalMission(goal)]);
  sim.enqueueSetup({ kind: 'setFogMode', mode: FOG_MODE.CLASSIC });
  arrange(sim);
  loadPassAfter(sim, FOG_SETTLED);
  return holds(sim);
}

/** Two landmasses split by a water column at cell 5. */
function splitMap(): TerrainMap {
  const typeIds = new Array<number>(MAP_CELLS * MAP_CELLS).fill(GRASS);
  for (let row = 0; row < MAP_CELLS; row++) typeIds[row * MAP_CELLS + 5] = WATER;
  return halfCellMapFromCells({ width: MAP_CELLS, height: MAP_CELLS, typeIds });
}
/** A node in the water column of {@link splitMap}. */
const SEA = { hx: 10, hy: 8 };

describe('SetVehicle', () => {
  it('stands a vehicle of the type for the player with the id', () => {
    const sim = firingSim([
      {
        opcode: 'SetVehicle',
        player: OWNER,
        tribe: VIKING,
        vehicleType: HANDCART,
        point: POINT,
        vehicleId: CART_ID,
        withCaptain: false,
      },
    ]);
    sim.run(PASS_TICKS);
    const [e] = vehicles(sim);
    if (e === undefined) throw new Error('no vehicle spawned');
    expect(vehicles(sim)).toHaveLength(1);
    expect(sim.world.get(e, Vehicle).vehicleType).toBe(HANDCART);
    expect(ownerOf(sim.world, e)).toBe(OWNER);
    expect(sim.world.get(e, MissionObjectId).id).toBe(CART_ID);
    expect(nodeOf(sim, e)).toEqual(POINT);
    expect([...sim.world.query(Person)]).toHaveLength(0);
  });

  /** The captain the flag seats: the type's `logiccommander` trade, aboard, owned and stamped like
   *  the vehicle. */
  function seatedCaptain(sim: Simulation): { vehicle: Entity; captain: Entity } {
    const [vehicle] = vehicles(sim);
    if (vehicle === undefined) throw new Error('no vehicle spawned');
    const captain = vehicleCommander(sim.world.get(vehicle, Vehicle));
    if (captain === null) throw new Error('no captain seated');
    expect(ownerOf(sim.world, captain)).toBe(OWNER);
    expect(sim.world.get(captain, MissionObjectId).id).toBe(CART_ID);
    expect(isAboardVehicle(sim.world, captain)).toBe(true);
    expect(missionObjects(sim.world, CART_ID)).toEqual([vehicle, captain]);
    return { vehicle, captain };
  }

  it.each([
    { name: 'a cart takes the trader, not its first passenger', vehicleType: HANDCART, job: TRADER },
    { name: 'the catapult takes the soldier', vehicleType: CATAPULT, job: SOLDIER },
  ])(
    'with the captain flag also seats the commander trade aboard with the vehicle id: $name',
    ({ vehicleType, job }) => {
      const sim = firingSim([
        {
          opcode: 'SetVehicle',
          player: OWNER,
          tribe: VIKING,
          vehicleType,
          point: POINT,
          vehicleId: CART_ID,
          withCaptain: true,
        },
      ]);
      sim.run(PASS_TICKS);
      const { captain } = seatedCaptain(sim);
      expect(sim.world.get(captain, Settler).jobType).toBe(job);
    },
  );

  it('seats the carrier at the helm of a ship set down at sea', () => {
    const sim = firingSim(
      [
        {
          opcode: 'SetVehicle',
          player: OWNER,
          tribe: VIKING,
          vehicleType: SHIP_SMALL,
          point: SEA,
          vehicleId: CART_ID,
          withCaptain: true,
        },
      ],
      testContent(),
      splitMap(),
    );
    sim.run(PASS_TICKS);
    const { vehicle, captain } = seatedCaptain(sim);
    expect(sim.world.get(vehicle, Vehicle).vehicleType).toBe(SHIP_SMALL);
    expect(sim.world.get(captain, Settler).jobType).toBe(CARRIER);
  });

  it.each([
    { name: 'of its seat', pinned: undefined, membership: 'seat' },
    { name: 'pinned to the people the line names', pinned: true, membership: undefined },
  ] as const)('makes the captain of the vehicle line $name', ({ pinned, membership }) => {
    const sim = firingSim([
      {
        opcode: 'SetVehicle',
        player: OWNER,
        tribe: VIKING,
        vehicleType: HANDCART,
        point: POINT,
        vehicleId: CART_ID,
        withCaptain: true,
        ...(pinned === undefined ? {} : { pinned }),
      },
    ]);
    sim.run(PASS_TICKS);
    const { captain } = seatedCaptain(sim);
    expect(sim.world.get(captain, Settler).membership).toBe(membership);
  });

  it('stands a vehicle pointed onto a house clear of its body and its door', () => {
    const sim = firingSim(
      [
        {
          opcode: 'SetVehicle',
          player: OWNER,
          tribe: VIKING,
          vehicleType: CATAPULT,
          point: POINT,
          vehicleId: CART_ID,
          withCaptain: false,
        },
      ],
      houseContent(),
    );
    sim.enqueueSetup({
      kind: 'placeBuilding',
      ...placing(sim.content, HUT, VIKING),
      x: POINT.hx,
      y: POINT.hy,
    });
    sim.run(PASS_TICKS);
    const [e] = vehicles(sim);
    if (e === undefined || sim.terrain === undefined) throw new Error('no vehicle spawned');
    const ctx = ctxOf(sim);
    const blocked = dynamicBlockOverlay(sim.world, ctx, sim.terrain);
    const doors = buildingDoorwayNodes(sim.world, ctx, sim.terrain);
    expect(blocked.has(sim.terrain.nodeAt(POINT.hx, POINT.hy))).toBe(true);
    const disc = vehicleFootprintNodes(sim.world, sim.content, sim.terrain, e);
    expect(disc.filter((node) => blocked.has(node) || doors.has(node))).toEqual([]);
  });

  it('reports a point off the map or a type the content lacks as a failed line', () => {
    const lines: MissionResultOp[] = [
      {
        opcode: 'SetVehicle',
        player: OWNER,
        tribe: VIKING,
        vehicleType: 99,
        point: POINT,
        vehicleId: CART_ID,
        withCaptain: false,
      },
      {
        opcode: 'SetVehicle',
        player: OWNER,
        tribe: VIKING,
        vehicleType: HANDCART,
        point: { hx: MAP_NODES + 5, hy: 1 },
        vehicleId: CART_ID,
        withCaptain: false,
      },
    ];
    for (const line of lines) {
      const sim = firingSim([line]);
      sim.run(LOAD_PASS);
      expect(vehicles(sim)).toHaveLength(0);
      expect(sim.events.current().filter((e) => e.kind === 'missionResultFailed')).toHaveLength(1);
    }
  });
});

describe('the removals', () => {
  it('RemoveVehicles takes every vehicle with the id off the map without a wreck, setting its crew down', () => {
    const sim = scriptedSim([firingMission([{ opcode: 'RemoveVehicles', vehicleId: CART_ID }])]);
    const doomed = cart(sim, { missionId: CART_ID });
    const spared = cart(sim, { at: FAR, missionId: OTHER_ID });
    spawn(sim, { player: OWNER, job: SCOUT, missionId: CREW_ID, at: { hx: POINT.hx + 2, hy: POINT.hy } });
    sim.step();
    const [crew] = missionObjects(sim.world, CREW_ID);
    if (crew === undefined) throw new Error('no crew');
    sim.enqueueSetup({ kind: 'attachToVehicle', entity: crew, vehicle: doomed });
    loadPassAfter(sim, BOARDED);
    expect(vehicles(sim)).toEqual([spared]);
    expect(sim.world.isAlive(crew)).toBe(true);
    expect(sim.world.has(crew, Rider)).toBe(false);
    const gone = sim.events.current().filter((e) => e.kind === 'vehicleDestroyed');
    expect(gone).toHaveLength(1);
    expect(gone[0]).toMatchObject({ entity: doomed, cause: 'script', ruins: [] });
  });

  it('RemoveVehiclesWithMissionId takes the crews with it only when the flag is set', () => {
    for (const flag of [false, true]) {
      const sim = scriptedSim([
        firingMission([{ opcode: 'RemoveVehiclesWithMissionId', vehicleId: CART_ID, flag }]),
      ]);
      const doomed = cart(sim, { missionId: CART_ID });
      spawn(sim, { player: OWNER, job: SCOUT, missionId: CREW_ID, at: { hx: POINT.hx + 2, hy: POINT.hy } });
      sim.step();
      const [crew] = missionObjects(sim.world, CREW_ID);
      if (crew === undefined) throw new Error('no crew');
      sim.enqueueSetup({ kind: 'attachToVehicle', entity: crew, vehicle: doomed });
      loadPassAfter(sim, BOARDED);
      expect(vehicles(sim)).toHaveLength(0);
      expect(sim.world.isAlive(crew)).toBe(!flag);
    }
  });
});

describe('ownership and ids', () => {
  it('ChangeVehiclesPlayerId hands the vehicles with the id over and leaves the crew its owner', () => {
    const sim = scriptedSim([
      firingMission([{ opcode: 'ChangeVehiclesPlayerId', vehicleId: CART_ID, player: OTHER }]),
    ]);
    const handed = cart(sim, { missionId: CART_ID });
    const kept = cart(sim, { at: FAR });
    spawn(sim, { player: OWNER, job: SCOUT, missionId: CREW_ID, at: { hx: POINT.hx + 2, hy: POINT.hy } });
    sim.step();
    const [crew] = missionObjects(sim.world, CREW_ID);
    if (crew === undefined) throw new Error('no crew');
    sim.enqueueSetup({ kind: 'attachToVehicle', entity: crew, vehicle: handed });
    loadPassAfter(sim, BOARDED);
    expect(ownerOf(sim.world, handed)).toBe(OTHER);
    expect(ownerOf(sim.world, kept)).toBe(OWNER);
    expect(ownerOf(sim.world, crew)).toBe(OWNER);
    expect(vehicleCommander(sim.world.get(handed, Vehicle))).toBe(crew);
  });

  it('ChangeMissionIdOfVehicles renumbers one id to another, and to none for 0', () => {
    const sim = firingSim([
      { opcode: 'ChangeMissionIdOfVehicles', vehicleId: CART_ID, index: OTHER_ID },
      { opcode: 'ChangeMissionIdOfVehicles', vehicleId: 7, index: 0 },
    ]);
    const renumbered = cart(sim, { missionId: CART_ID });
    const cleared = cart(sim, { at: FAR, missionId: 7 });
    sim.run(PASS_TICKS);
    expect(sim.world.get(renumbered, MissionObjectId).id).toBe(OTHER_ID);
    expect(sim.world.has(cleared, MissionObjectId)).toBe(false);
  });

  it("ChangeMissionIdOfVehiclesInRange stamps the player's vehicles inside the area alone", () => {
    const sim = firingSim([
      {
        opcode: 'ChangeMissionIdOfVehiclesInRange',
        player: OWNER,
        vehicleId: CART_ID,
        point: POINT,
        range: AREA,
      },
    ]);
    const inside = cart(sim, { at: { hx: POINT.hx + 2, hy: POINT.hy } });
    const outside = cart(sim, { at: FAR });
    const foreign = cart(sim, { at: POINT, owner: OTHER });
    sim.run(PASS_TICKS);
    expect(sim.world.tryGet(inside, MissionObjectId)?.id).toBe(CART_ID);
    expect(sim.world.has(outside, MissionObjectId)).toBe(false);
    expect(sim.world.has(foreign, MissionObjectId)).toBe(false);
  });

  it("ChangeMissionIdOfPlayersVehiclesOnContinent stamps the vehicles on the point's landmass", () => {
    const west = { hx: 4, hy: 8 };
    const east = { hx: 20, hy: 8 };
    const sim = missionSim(
      [
        {
          successfullIf: SUCCESSFUL_IF.all,
          active: true,
          visible: false,
          goals: [],
          results: [
            {
              opcode: 'ChangeMissionIdOfPlayersVehiclesOnContinent',
              player: OWNER,
              point: west,
              vehicleId: CART_ID,
            },
          ],
        },
      ],
      testContent(),
      splitMap(),
    );
    const near = cart(sim, { at: { hx: 6, hy: 12 } });
    const across = cart(sim, { at: east });
    sim.run(PASS_TICKS);
    expect(sim.world.tryGet(near, MissionObjectId)?.id).toBe(CART_ID);
    expect(sim.world.has(across, MissionObjectId)).toBe(false);
  });
});

describe('the crew results', () => {
  it('AttachHumanToVehicle seats every admitted human with the id on the first vehicle with the vehicle id', () => {
    const sim = firingSim([{ opcode: 'AttachHumanToVehicle', humanId: CREW_ID, vehicleId: CART_ID }]);
    const first = cart(sim, { missionId: CART_ID });
    const second = cart(sim, { at: FAR, missionId: CART_ID });
    const near = { hx: POINT.hx + 2, hy: POINT.hy };
    spawn(sim, { player: OWNER, job: SCOUT, missionId: CREW_ID, at: near });
    spawn(sim, { player: OWNER, job: SOLDIER, missionId: CREW_ID, at: near }); // not a cart trade
    spawn(sim, { player: OTHER, job: SCOUT, missionId: CREW_ID, at: near }); // another owner
    sim.run(PASS_TICKS);
    const seated = vehiclePassengers(sim.world.get(first, Vehicle)).map((seat) => seat.entity);
    expect(seated).toHaveLength(1);
    expect(sim.world.get(seated[0] as Entity, Settler).jobType).toBe(SCOUT);
    expect(vehiclePassengers(sim.world.get(second, Vehicle))).toHaveLength(0);
    expect(sim.events.current().filter((e) => e.kind === 'riderRefused')).toHaveLength(0);
  });

  it('DetachHumanFromVehicle frees every rider with the id where it stands', () => {
    const sim = scriptedSim([firingMission([{ opcode: 'DetachHumanFromVehicle', humanId: CREW_ID }])]);
    const e = cart(sim);
    spawn(sim, { player: OWNER, job: SCOUT, missionId: CREW_ID, at: { hx: POINT.hx + 2, hy: POINT.hy } });
    sim.step();
    const [crew] = missionObjects(sim.world, CREW_ID);
    if (crew === undefined) throw new Error('no crew');
    sim.enqueueSetup({ kind: 'attachToVehicle', entity: crew, vehicle: e });
    sim.step();
    expect(sim.world.has(crew, Rider)).toBe(true);
    runLoadPass(sim);
    expect(sim.world.has(crew, Rider)).toBe(false);
    expect(vehiclePassengers(sim.world.get(e, Vehicle))).toHaveLength(0);
  });

  it('DetachHumanFromVehicle taken at sea is carried out the moment the ship moors', () => {
    const sim = scriptedSim(
      [firingMission([{ opcode: 'DetachHumanFromVehicle', humanId: CREW_ID }])],
      testContent(),
      splitMap(),
    );
    const ship = cart(sim, { type: SHIP_SMALL, at: SEA });
    spawn(sim, { player: OWNER, job: SCOUT, missionId: CREW_ID, at: { hx: SEA.hx - 4, hy: SEA.hy } });
    sim.step();
    const [crew] = missionObjects(sim.world, CREW_ID);
    if (crew === undefined) throw new Error('no crew');
    sim.enqueueSetup({ kind: 'attachToVehicle', entity: crew, vehicle: ship });
    sim.run(BOARD_TICKS);
    expect(isAboardVehicle(sim.world, crew)).toBe(true);
    sim.world.mut(ship, Vehicle).moored = false; // cast off
    runLoadPass(sim);
    expect(isAboardVehicle(sim.world, crew)).toBe(true); // nobody steps off at sea
    expect(sim.world.get(crew, Rider).leaving).toEqual({ to: null });
    expect(sim.events.current().filter((e) => e.kind === 'riderRefused')).toEqual([]);
    sim.world.mut(ship, Vehicle).moored = true;
    sim.step();
    expect(sim.world.has(crew, Rider)).toBe(false);
    expect(vehiclePassengers(sim.world.get(ship, Vehicle))).toHaveLength(0);
    const mooring = sim.world.get(ship, Vehicle).mooring;
    if (mooring === null) throw new Error('the ship lies unmoored');
    expect(hexDistance(nodeOf(sim, crew), mooring)).toBeLessThanOrEqual(1);
  });

  it('a SendHuman behind a held detach walks the crew on from the shore it lands on', () => {
    // A point inland of the shore the crew boarded from, where the ship moors again.
    const inland = { hx: SEA.hx - 6, hy: SEA.hy + 6 };
    const sim = scriptedSim(
      [
        firingMission([
          { opcode: 'DetachHumanFromVehicle', humanId: CREW_ID },
          { opcode: 'SendHuman', humanId: CREW_ID, point: inland },
        ]),
      ],
      testContent(),
      splitMap(),
    );
    const ship = cart(sim, { type: SHIP_SMALL, at: SEA });
    spawn(sim, { player: OWNER, job: SCOUT, missionId: CREW_ID, at: { hx: SEA.hx - 4, hy: SEA.hy } });
    sim.step();
    const [crew] = missionObjects(sim.world, CREW_ID);
    if (crew === undefined) throw new Error('no crew');
    sim.enqueueSetup({ kind: 'attachToVehicle', entity: crew, vehicle: ship });
    sim.run(BOARD_TICKS);
    sim.world.mut(ship, Vehicle).moored = false; // cast off
    runLoadPass(sim);
    expect(isAboardVehicle(sim.world, crew)).toBe(true);
    expect(sim.world.get(crew, Rider).leaving).toEqual({ to: inland });
    sim.world.mut(ship, Vehicle).moored = true;
    sim.step();
    expect(sim.world.has(crew, Rider)).toBe(false);
    expect(sim.world.has(crew, PlayerOrder)).toBe(true);
    const goal = sim.world.get(crew, MoveGoal).cell;
    const terrain = sim.terrain;
    if (terrain === undefined) throw new Error('the split map is missing');
    const { x, y } = terrain.coordsOf(goal);
    expect(hexDistance({ hx: x, hy: y }, inland)).toBeLessThanOrEqual(1);
  });
});

describe('SendHuman for a passenger', () => {
  const INLAND = { hx: SEA.hx - 6, hy: SEA.hy + 6 };

  /** A scout with the crew id boarded on a ship in {@link splitMap}'s water column. */
  function boardedShip(sim: Simulation): { ship: Entity; crew: Entity } {
    const ship = cart(sim, { type: SHIP_SMALL, at: SEA });
    spawn(sim, { player: OWNER, job: SCOUT, missionId: CREW_ID, at: { hx: SEA.hx - 4, hy: SEA.hy } });
    sim.step();
    const [crew] = missionObjects(sim.world, CREW_ID);
    if (crew === undefined) throw new Error('no crew');
    sim.enqueueSetup({ kind: 'attachToVehicle', entity: crew, vehicle: ship });
    sim.run(BOARD_TICKS);
    expect(isAboardVehicle(sim.world, crew)).toBe(true);
    return { ship, crew };
  }

  function sendSim(): Simulation {
    return scriptedSim(
      [firingMission([{ opcode: 'SendHuman', humanId: CREW_ID, point: INLAND }])],
      testContent(),
      splitMap(),
    );
  }

  it('steps a passenger of a moored ship out at the door and walks him to the point', () => {
    const sim = sendSim();
    const { ship, crew } = boardedShip(sim);
    expect(sim.world.get(ship, Vehicle).moored).toBe(true);
    runLoadPass(sim);
    expect(sim.world.has(crew, Rider)).toBe(false);
    expect(sim.world.has(crew, MoveGoal)).toBe(true);
  });

  it('drops the order silently for a passenger of a ship at sea, keeping nothing for landfall', () => {
    const sim = sendSim();
    const { ship, crew } = boardedShip(sim);
    sim.world.mut(ship, Vehicle).moored = false; // cast off
    runLoadPass(sim);
    expect(isAboardVehicle(sim.world, crew)).toBe(true);
    expect(sim.world.get(crew, Rider).leaving).toBeNull();
    expect(sim.events.current().filter((e) => e.kind === 'riderRefused')).toEqual([]);
    sim.world.mut(ship, Vehicle).moored = true;
    sim.step();
    expect(isAboardVehicle(sim.world, crew)).toBe(true);
  });

  it('stops a moving land vehicle and drops its passenger walk', () => {
    const sim = scriptedSim([firingMission([{ opcode: 'SendHuman', humanId: CREW_ID, point: INLAND }])]);
    const e = cart(sim);
    spawn(sim, { player: OWNER, job: SCOUT, missionId: CREW_ID, at: { hx: POINT.hx + 2, hy: POINT.hy } });
    sim.step();
    const [crew] = missionObjects(sim.world, CREW_ID);
    if (crew === undefined) throw new Error('no crew');
    sim.enqueueSetup({ kind: 'attachToVehicle', entity: crew, vehicle: e });
    sim.run(BOARD_TICKS);
    expect(isAboardVehicle(sim.world, crew)).toBe(true);
    sim.enqueueSetup({ kind: 'moveVehicle', vehicle: e, x: FAR.hx, y: FAR.hy });
    sim.step();
    expect(sim.world.has(e, VehicleDrive)).toBe(true);
    runLoadPass(sim);
    expect(isAboardVehicle(sim.world, crew)).toBe(true);
    expect(sim.world.get(e, Vehicle).task).toBe('interrupted');
  });
});

describe('MoveUnitsInArea', () => {
  it("stacks the player's vehicles at the destination and submits their move orders", () => {
    const destination = { hx: POINT.hx, hy: POINT.hy + 20 };
    const sim = firingSim([
      {
        opcode: 'MoveUnitsInArea',
        player: OWNER,
        point: POINT,
        range: AREA,
        index: destination.hx,
        extra: destination.hy,
      },
    ]);
    const moved = cart(sim, { at: { hx: POINT.hx + 1, hy: POINT.hy } });
    const other = cart(sim, { at: { hx: POINT.hx - 1, hy: POINT.hy } });
    const left = cart(sim, { at: FAR });
    const foreign = cart(sim, { at: POINT, owner: OTHER });
    sim.run(LOAD_PASS);
    expect(sim.events.current().filter((event) => event.kind === 'vehicleMoveRefused')).toEqual([
      { kind: 'vehicleMoveRefused', entity: moved, player: OWNER, reason: 'noCommander' },
      { kind: 'vehicleMoveRefused', entity: other, player: OWNER, reason: 'noCommander' },
    ]);
    for (const e of [moved, other]) {
      expect(nodeOf(sim, e)).toEqual(destination);
      expect(sim.world.has(e, VehicleDrive)).toBe(false);
    }
    expect(nodeOf(sim, moved)).toEqual(nodeOf(sim, other));
    expect(nodeOf(sim, left)).toEqual(FAR);
    expect(nodeOf(sim, foreign)).toEqual(POINT);
  });
});

describe('MoveUnitsInArea over water', () => {
  it('teleports exactly to a destination at sea and leaves a vehicle loading into a ship alone', () => {
    const source = { hx: 4, hy: 8 };
    const sim = missionSim(
      [
        {
          successfullIf: SUCCESSFUL_IF.all,
          active: true,
          visible: false,
          goals: [],
          results: [
            {
              opcode: 'MoveUnitsInArea',
              player: OWNER,
              point: source,
              range: 2,
              index: SEA.hx,
              extra: SEA.hy,
            },
          ],
        },
      ],
      testContent(),
      splitMap(),
    );
    const moved = cart(sim, { at: source });
    const loading = cart(sim, { at: { hx: source.hx, hy: source.hy + 2 } });
    sim.world.mut(loading, Vehicle).carrier = moved; // stands in for a ship it is driving into
    sim.run(PASS_TICKS);
    const terrain = sim.terrain;
    if (terrain === undefined) throw new Error('mapped sim expected');
    const at = nodeOf(sim, moved);
    expect(at).toEqual(SEA);
    expect(nodeOf(sim, loading)).toEqual({ hx: source.hx, hy: source.hy + 2 });
  });
});

describe('the vehicle goals', () => {
  it("GoodsInVehicles sums the hold of every vehicle with the id, under the hold's alias", () => {
    const goal: MissionGoalOp = { opcode: 'GoodsInVehicles', vehicleId: CART_ID, good: WOOD, amount: 5 };
    expect(
      goalVerdict(goal, (sim) => {
        cart(sim, { missionId: CART_ID, goods: [{ good: WOOD, amount: 3 }] });
        cart(sim, { at: FAR, missionId: CART_ID, goods: [{ good: WOOD, amount: 2 }] });
      }),
    ).toBe(true);
    expect(
      goalVerdict(goal, (sim) => {
        cart(sim, { missionId: CART_ID, goods: [{ good: WOOD, amount: 3 }] });
        cart(sim, { at: FAR, missionId: OTHER_ID, goods: [{ good: WOOD, amount: 2 }] });
      }),
    ).toBe(false);
    // Nothing carrying the id fails even an amount of 0.
    expect(goalVerdict({ ...goal, amount: 0 }, () => {})).toBe(false);
  });

  it('FindVehicles holds once a vehicle with the id stands on a point the player explored', () => {
    const goal: MissionGoalOp = { opcode: 'FindVehicles', player: OWNER, vehicleId: CART_ID };
    expect(goalVerdict(goal, (sim) => cart(sim, { missionId: CART_ID, owner: OTHER }))).toBe(false);
    expect(
      goalVerdict(goal, (sim) => {
        cart(sim, { missionId: CART_ID, owner: OTHER });
        spawn(sim, { player: OWNER, at: POINT }); // the owner's own eye reveals the point
      }),
    ).toBe(true);
    expect(goalVerdict(goal, () => {})).toBe(false);
  });

  it("the range goals measure from the vehicle's standing node", () => {
    const near = { hx: POINT.hx + 2, hy: POINT.hy };
    expect(
      goalVerdict({ opcode: 'FindPosByVehicles', vehicleId: CART_ID, point: POINT, range: AREA }, (sim) => {
        cart(sim, { at: near, missionId: CART_ID });
      }),
    ).toBe(true);
    expect(
      goalVerdict({ opcode: 'FindPosByVehicles', vehicleId: CART_ID, point: POINT, range: AREA }, (sim) => {
        cart(sim, { at: FAR, missionId: CART_ID });
      }),
    ).toBe(false);
    expect(
      goalVerdict(
        { opcode: 'FindHumansByVehicles', vehicleId: CART_ID, humanId: CREW_ID, range: AREA },
        (sim) => {
          cart(sim, { at: near, missionId: CART_ID });
          spawn(sim, { player: OWNER, missionId: CREW_ID, at: POINT });
        },
      ),
    ).toBe(true);
    expect(
      goalVerdict(
        { opcode: 'FindVehiclesByVehicles', vehicleId: CART_ID, otherVehicleId: OTHER_ID, range: AREA },
        (sim) => {
          cart(sim, { at: near, missionId: CART_ID });
          cart(sim, { at: POINT, missionId: OTHER_ID });
        },
      ),
    ).toBe(true);
    expect(
      goalVerdict(
        { opcode: 'FindVehiclesByVehicles', vehicleId: CART_ID, otherVehicleId: OTHER_ID, range: AREA },
        (sim) => {
          cart(sim, { at: near, missionId: CART_ID });
          cart(sim, { at: FAR, missionId: OTHER_ID });
        },
      ),
    ).toBe(false);
    expect(
      goalVerdict(
        { opcode: 'FindHousesByVehicles', vehicleId: CART_ID, objectId: OTHER_ID, range: AREA },
        (sim) => {
          cart(sim, { at: near, missionId: CART_ID });
          sim.enqueueSetup({
            kind: 'placeBuilding',
            ...placing(sim.content, 1, VIKING),
            x: POINT.hx,
            y: POINT.hy,
            owner: OWNER,
            force: true,
            missionId: OTHER_ID,
          });
        },
      ),
    ).toBe(true);
  });

  it('FindPosByPlayersMapMoveable and FindHumansByPlayersMM admit a vehicle of the player', () => {
    const goal: MissionGoalOp = {
      opcode: 'FindPosByPlayersMapMoveable',
      player: OWNER,
      point: POINT,
      range: AREA,
    };
    expect(goalVerdict(goal, (sim) => cart(sim, { at: POINT }))).toBe(true);
    expect(goalVerdict(goal, (sim) => cart(sim, { at: POINT, owner: OTHER }))).toBe(false);
    // Wide, since an idle settler drifts a few nodes before the first pass comes round.
    const near: MissionGoalOp = {
      opcode: 'FindHumansByPlayersMM',
      humanId: CREW_ID,
      player: OWNER,
      range: 10,
    };
    expect(
      goalVerdict(near, (sim) => {
        cart(sim, { at: POINT });
        spawn(sim, { player: OTHER, missionId: CREW_ID, at: { hx: POINT.hx + 2, hy: POINT.hy } });
      }),
    ).toBe(true);
    expect(
      goalVerdict(near, (sim) => {
        cart(sim, { at: { hx: POINT.hx + 30, hy: POINT.hy } });
        spawn(sim, { player: OTHER, missionId: CREW_ID, at: { hx: POINT.hx + 2, hy: POINT.hy } });
      }),
    ).toBe(false);
  });

  it('IsHumanInVehicle holds when every human with the id is aboard a vehicle with the vehicle id', () => {
    const sim = goalSim({ opcode: 'IsHumanInVehicle', humanId: CREW_ID, vehicleId: CART_ID });
    const e = cart(sim, { missionId: CART_ID });
    spawn(sim, { player: OWNER, job: SCOUT, missionId: CREW_ID, at: { hx: POINT.hx + 2, hy: POINT.hy } });
    sim.step();
    const [crew] = missionObjects(sim.world, CREW_ID);
    if (crew === undefined) throw new Error('no crew');
    sim.enqueueSetup({ kind: 'attachToVehicle', entity: crew, vehicle: e });
    sim.step();
    expect(holds(sim)).toBe(false); // seated, still outside
    sim.run(BOARD_TICKS);
    expect(isAboardVehicle(sim.world, crew)).toBe(true); // a passenger steps in unasked
    sim.run(MISSION_EVALUATION_TICKS);
    expect(holds(sim)).toBe(true);
  });

  it('IsHumanInVehicle reads group 0 of either side as every unit of its kind never given one', () => {
    const anyone = {
      opcode: 'IsHumanInVehicle',
      humanId: UNTAGGED_GROUP_NUMBER,
      vehicleId: CART_ID,
    } as const;
    // A person never given a group stands outside, so not everyone untagged is aboard.
    expect(goalVerdict(anyone, (sim) => spawn(sim, { player: OWNER }))).toBe(false);
    expect(goalVerdict(anyone, () => {})).toBe(true); // nobody untagged: an empty group holds
    const crew = { opcode: 'IsHumanInVehicle', humanId: CREW_ID, vehicleId: UNTAGGED_GROUP_NUMBER } as const;
    const aboard = (vehicleId?: number) => (sim: Simulation) => {
      const e = cart(sim, vehicleId === undefined ? {} : { missionId: vehicleId });
      spawn(sim, { player: OWNER, job: SCOUT, missionId: CREW_ID, at: { hx: POINT.hx + 2, hy: POINT.hy } });
      sim.step();
      const [rider] = missionObjects(sim.world, CREW_ID);
      if (rider === undefined) throw new Error('no crew');
      if (!seatPassenger(sim.world, e, rider)) throw new Error('no seat for the rider');
      boardRider(sim.world, rider, e);
    };
    expect(goalVerdict(crew, aboard())).toBe(true);
    expect(goalVerdict(crew, aboard(CART_ID))).toBe(false);
  });

  it("the area goals count the player's vehicles of the type and their holds, 0 holding over nothing", () => {
    const count: MissionGoalOp = {
      opcode: 'NumberOfVehiclesInArea',
      player: OWNER,
      vehicleType: HANDCART,
      amount: 2,
      point: POINT,
      range: AREA,
    };
    expect(
      goalVerdict(count, (sim) => {
        cart(sim, { at: POINT });
        cart(sim, { at: { hx: POINT.hx + 2, hy: POINT.hy } });
        cart(sim, { at: FAR });
      }),
    ).toBe(true);
    expect(
      goalVerdict(count, (sim) => {
        cart(sim, { at: POINT });
        cart(sim, { at: { hx: POINT.hx + 2, hy: POINT.hy }, type: CATAPULT });
      }),
    ).toBe(false);
    expect(goalVerdict({ ...count, amount: 0 }, () => {})).toBe(true);
    const goods: MissionGoalOp = {
      opcode: 'NumberOfGoodsInVehiclesInArea',
      player: OWNER,
      vehicleType: HANDCART,
      good: PLANK,
      amount: 4,
      point: POINT,
      range: AREA,
    };
    expect(
      goalVerdict(goods, (sim) => {
        cart(sim, { at: POINT, goods: [{ good: PLANK, amount: 3 }] });
        cart(sim, { at: { hx: POINT.hx + 2, hy: POINT.hy }, goods: [{ good: PLANK, amount: 1 }] });
      }),
    ).toBe(true);
    expect(
      goalVerdict(goods, (sim) => {
        cart(sim, { at: POINT, goods: [{ good: PLANK, amount: 3 }] });
        cart(sim, { at: FAR, goods: [{ good: PLANK, amount: 1 }] });
      }),
    ).toBe(false);
  });
});

describe('a loaded cart', () => {
  it("asks for the cargo it spawned with, so a script's vehicle stock is not flushed by its carrier", () => {
    const sim = firingSim([]);
    const e = cart(sim, { goods: [{ good: WOOD, amount: 3 }] });
    expect(sim.world.get(e, VehicleStock).lines.get(WOOD)).toEqual({ current: 3, wanted: 3, reserved: 3 });
  });
});

describe('the sample lines stay well formed', () => {
  it('runs every vehicle line on an empty world without a report', () => {
    const results: MissionResultOp[] = [
      { opcode: 'RemoveVehicles', vehicleId: CART_ID },
      { opcode: 'RemoveVehiclesWithMissionId', vehicleId: CART_ID, flag: true },
      { opcode: 'ChangeVehiclesPlayerId', vehicleId: CART_ID, player: OTHER },
      { opcode: 'AttachHumanToVehicle', humanId: CREW_ID, vehicleId: CART_ID },
      { opcode: 'DetachHumanFromVehicle', humanId: CREW_ID },
      { opcode: 'ChangeMissionIdOfVehicles', vehicleId: CART_ID, index: OTHER_ID },
    ];
    const sim = firingSim(results, testContent(), grassNodeMap(MAP_NODES, MAP_NODES));
    sim.run(PASS_TICKS);
    expect(
      sim.events.current().filter((e) => e.kind === 'missionUnsupported' || e.kind === 'missionResultFailed'),
    ).toEqual([]);
  });
});
