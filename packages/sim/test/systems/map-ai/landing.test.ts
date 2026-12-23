import { MAP_AI_ANY_VEHICLE, type MapAiTask } from '@open-northland/data';
import { describe, expect, it } from 'vitest';
import { MapAiState, mapAiEntity, Position, Rider, Vehicle } from '../../../src/components/index.js';
import type { Entity } from '../../../src/ecs/world.js';
import {
  exportSaveGame,
  halfCellMapFromCells,
  parseSaveGame,
  restoreSimulation,
  type Simulation,
  serializeSaveGame,
  type TerrainMap,
} from '../../../src/index.js';
import { LANDING_SAIL_TICKS } from '../../../src/systems/map-ai/landing.js';
import { MILITARY_MODE } from '../../../src/systems/readviews/index.js';
import { createVehicle } from '../../../src/systems/vehicles/index.js';
import { ctxOf } from '../../fixtures/context.js';
import {
  armedContent,
  CONDITION_ALWAYS,
  FOE,
  nodeOf,
  placeBuilt,
  planSim,
  programOf,
  runUntil,
  SEAT,
  SPEARMAN,
  STOCK_TYPE,
  seatRow,
  spawnMen,
  VIKING,
} from '../../fixtures/map-ai-seat.js';

/** Cells: the west island, a strait, the east island. */
const MAP_CELLS = { width: 70, height: 60 };
const STRAIT_FROM = 22;
const STRAIT_TO = 42;
const GRASS = 0;
const WATER = 1;
const SHIP = 3;
const SHIP_SEATS = 3;
/** The ship's door distance: it moors this many hex steps off its shore point. */
const SHIP_DOOR_DISTANCE = 4;
const CARRIER = 24;
/** Nodes: the ship off the west shore, the band beside it, the shore and the foe's store over the strait. */
const SHIP_AT = { x: 46, y: 20 };
const RALLY = { x: 36, y: 20 };
const LAND_AT = { x: 88, y: 40 };
const FOE_STORE = { x: 110, y: 40 };
const AREA_RANGE = 12;
/** Ample time to gather, board, sail the strait, land and raze a store. */
const LANDING_LIMIT_TICKS = 9000;
/** A node of the east island too far from its shore for any ship to moor at. */
const INLAND = { hx: 130, hy: 60 };

function islands(height = MAP_CELLS.height): TerrainMap {
  const { width } = MAP_CELLS;
  const typeIds = new Array<number>(width * height).fill(GRASS);
  for (let row = 0; row < height; row++)
    for (let col = STRAIT_FROM; col < STRAIT_TO; col++) typeIds[row * width + col] = WATER;
  return halfCellMapFromCells({ width, height, typeIds });
}

const shipRow = {
  typeId: SHIP,
  id: 'ship_small',
  jobId: 52,
  stockSlots: 0,
  passengerSlots: SHIP_SEATS,
  logicSize: 2,
  passengerJobs: [SPEARMAN],
  commanderJob: CARRIER,
  passengerVector: { direction: 2, distance: SHIP_DOOR_DISTANCE },
  hitpoints: 5000,
};

const landing: MapAiTask = {
  kind: 'landing',
  priority: 10,
  condition: CONDITION_ALWAYS,
  x: FOE_STORE.x,
  y: FOE_STORE.y,
  range: AREA_RANGE,
  min: 1,
  max: 0,
  rallyX: RALLY.x,
  rallyY: RALLY.y,
  vehicleType: MAP_AI_ANY_VEHICLE,
  landX: LAND_AT.x,
  landY: LAND_AT.y,
  stance: MILITARY_MODE.ATTACK,
};

/** A ship of the seat's, moored off the west shore. */
function seatShip(sim: Simulation, at = SHIP_AT): Entity {
  const ship = createVehicle(sim.world, ctxOf(sim), {
    vehicleType: SHIP,
    ...at,
    tribe: VIKING,
    owner: SEAT,
  });
  if (ship === null) throw new Error('setup: the ship was refused');
  return ship;
}

const phaseOf = (sim: Simulation) =>
  mapAiEntity(sim.world, SEAT) === null ? undefined : programOf(sim).tasks[0]?.landing?.phase;

function landOf(sim: Simulation, e: Entity): number | null {
  const terrain = sim.terrain;
  if (terrain === undefined || !sim.world.has(e, Position)) return null;
  const at = nodeOf(sim, e);
  return terrain.componentOf(terrain.nodeAt(at.hx, at.hy));
}

describe('ai program - landing', () => {
  it("sails its band over the strait on the seat's ship, across a save, sets it ashore and razes the foe's store there", () => {
    const sim = planSim(islands(), seatRow([landing]), armedContent([shipRow]));
    const store = placeBuilt(sim, STOCK_TYPE, FOE_STORE, FOE);
    createVehicle(sim.world, ctxOf(sim), { vehicleType: SHIP, ...SHIP_AT, tribe: VIKING, owner: SEAT });
    const band = spawnMen(sim, SHIP_SEATS, { x: RALLY.x - 4, y: RALLY.y });
    const [first] = band;
    if (first === undefined) throw new Error('setup: the band was refused');
    const home = landOf(sim, first);
    const shore = sim.terrain?.componentOf(sim.terrain.nodeAt(LAND_AT.x, LAND_AT.y));
    expect(home).not.toBe(shore);

    const phases: string[] = [];
    const watch = (run: Simulation): string | undefined => {
      const phase = phaseOf(run);
      if (phase !== undefined && phases.at(-1) !== phase) phases.push(phase);
      return phase;
    };
    expect(runUntil(sim, LANDING_LIMIT_TICKS, () => watch(sim) === 'sailing')).toBe(true);

    // At sea the game is saved and played on from the save.
    const restored = restoreSimulation(parseSaveGame(JSON.parse(serializeSaveGame(exportSaveGame(sim)))), {
      content: sim.content,
      map: islands(),
      ...(sim.mapAiScript !== undefined ? { mapAiScript: sim.mapAiScript } : {}),
    });
    expect(restored.hashState()).toBe(sim.hashState());
    const ashore = () => band.every((e) => landOf(restored, e) === shore && !restored.world.has(e, Rider));
    expect(runUntil(restored, LANDING_LIMIT_TICKS, () => watch(restored) === 'ashore' && ashore())).toBe(
      true,
    );
    expect(phases).toEqual(['gathering', 'boarding', 'sailing', 'ashore']);
    // The ship lies at the far shore it set the band down on.
    const [ship] = [...restored.world.query(Vehicle)];
    if (ship === undefined) throw new Error('the ship is gone');
    expect(landOf(restored, ship)).not.toBe(home);
    expect(restored.world.get(ship, Vehicle).moored).toBe(true);

    // Entities keep their ids through a save.
    expect(runUntil(restored, LANDING_LIMIT_TICKS, () => !restored.world.isAlive(store))).toBe(true);
    expect(restored.checkInvariants()).toEqual([]);
  });

  it("sails back and sets its band down on the rally point's land when its shore keeps refusing it", () => {
    const sim = planSim(islands(), seatRow([landing]), armedContent([shipRow]));
    placeBuilt(sim, STOCK_TYPE, FOE_STORE, FOE);
    const ship = seatShip(sim);
    const band = spawnMen(sim, SHIP_SEATS, { x: RALLY.x - 4, y: RALLY.y });
    const [first] = band;
    if (first === undefined) throw new Error('setup: the band was refused');
    const home = landOf(sim, first);
    expect(runUntil(sim, LANDING_LIMIT_TICKS, () => phaseOf(sim) === 'boarding')).toBe(true);
    // A shore far inland, where no ship moors, refuses every dock the voyage gives.
    const program = mapAiEntity(sim.world, SEAT);
    const voyage = program === null ? undefined : sim.world.mut(program, MapAiState).tasks[0]?.landing;
    if (voyage === undefined) throw new Error('the voyage is gone');
    voyage.shore = { ...INLAND };

    expect(runUntil(sim, LANDING_LIMIT_TICKS, () => phaseOf(sim) === 'sailing')).toBe(true);
    const sailed = sim.tick;
    expect(runUntil(sim, LANDING_LIMIT_TICKS, () => phaseOf(sim) === 'ashore')).toBe(true);
    expect(sim.tick - sailed).toBeGreaterThanOrEqual(LANDING_SAIL_TICKS);
    const mooring = sim.world.get(ship, Vehicle).mooring;
    expect(
      mooring === null ? null : sim.terrain?.componentOf(sim.terrain.nodeAt(mooring.hx, mooring.hy)),
    ).toBe(home);
    // Set down short of its shore, the band is the task's again.
    expect(runUntil(sim, LANDING_LIMIT_TICKS, () => phaseOf(sim) !== 'ashore')).toBe(true);
    expect(band.map((e) => sim.world.has(e, Rider) || landOf(sim, e) !== home)).toEqual(
      band.map(() => false),
    );
  });
});
