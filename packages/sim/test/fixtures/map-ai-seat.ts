import { type ContentSet, type MapAiSeat, type MapAiTask, parseContentSet } from '@open-northland/data';
import {
  Building,
  type ComputerModuleEnables,
  MapAiState,
  type MapAiStateData,
  mapAiEntity,
  Position,
  Settler,
  setDiplomacyStance,
} from '../../src/components/index.js';
import type { DeepReadonly, Entity } from '../../src/ecs/world.js';
import { Simulation, type TerrainMap } from '../../src/index.js';
import { nodeOfPosition } from '../../src/nav/halfcell.js';
import { CONDITION_ALWAYS } from '../../src/systems/map-ai/index.js';
import { ARMOR_MATERIAL } from '../../src/systems/readviews/combat.js';
import { aiContent } from './ai-content.js';
import { placing } from './buildings.js';

// A computer seat running one plan task beside a rival, for the map-AI task tests.

export const VIKING = 1;
/** The seat whose plan runs, and its rival. */
export const SEAT = 2;
export const FOE = 3;
export const SPEARMAN = 32;
export const CIVILIST = 6;
export const STOCK_TYPE = 13;
/** A spear's blow on every armour and on buildings, so a band razes a building in a short run. */
const SPEAR_DAMAGE = 100;
const DAMAGE_COLUMNS = Object.values(ARMOR_MATERIAL).map(String);

/** {@link aiContent} with its spearman's blow armed, and the given `vehicles`. */
export function armedContent(vehicles: readonly unknown[] = []): ContentSet {
  const base = aiContent(vehicles);
  const damage = Object.fromEntries(DAMAGE_COLUMNS.map((m) => [m, SPEAR_DAMAGE]));
  return parseContentSet({
    ...base,
    weapons: base.weapons.map((w) => (w.jobType === SPEARMAN ? { ...w, damage } : w)),
  });
}

/** The seat's plan with `tasks`, its computer player's military part switched off. */
export function seatRow(tasks: readonly MapAiTask[], rows: Partial<MapAiSeat> = {}): MapAiSeat {
  return {
    player: SEAT,
    allDisabled: false,
    computerDisabled: false,
    disabledComputerModules: ['military'],
    conditions: [],
    tasks: [...tasks],
    ...rows,
  };
}

/** A sim of `map` running `row` for {@link SEAT}, the parts of its computer player `modules` names
 *  switched as it says (by default its military part off), the seat and {@link FOE} at war. */
export function planSim(
  map: TerrainMap,
  row: MapAiSeat,
  content: ContentSet = armedContent(),
  modules: Partial<ComputerModuleEnables> = { military: false },
): Simulation {
  const sim = new Simulation({ seed: 1, content, map, mapAiScript: [row] });
  sim.enqueueSetup({ kind: 'setNeedsEnabled', enabled: false });
  sim.enqueueSetup({ kind: 'setAiControl', player: SEAT, enabled: true, modules });
  for (const player of [SEAT, FOE])
    sim.enqueueSetup({ kind: 'setPlayerPlacementTribes', player, tribes: [VIKING] });
  sim.step();
  setDiplomacyStance(sim.world, SEAT, FOE, 'enemy');
  setDiplomacyStance(sim.world, FOE, SEAT, 'enemy');
  return sim;
}

/** `count` men of `jobType` for `owner` in a row from `at`, two nodes apart. */
export function spawnMen(
  sim: Simulation,
  count: number,
  at: { x: number; y: number },
  owner = SEAT,
  jobType = SPEARMAN,
): Entity[] {
  const before = new Set(sim.world.query(Settler));
  for (let i = 0; i < count; i++)
    sim.enqueueSetup({ kind: 'spawnSettler', jobType, x: at.x + 2 * i, y: at.y, tribe: VIKING, owner });
  sim.step();
  return [...sim.world.query(Settler)].filter((e) => !before.has(e));
}

/** A finished building of `buildingType` for `owner` at `at`. */
export function placeBuilt(
  sim: Simulation,
  buildingType: number,
  at: { x: number; y: number },
  owner: number,
): Entity {
  const before = new Set(sim.world.query(Building));
  sim.enqueueSetup({
    kind: 'placeBuilding',
    ...placing(sim.content, buildingType, VIKING),
    ...at,
    owner,
    force: true,
    underConstruction: false,
  });
  sim.step();
  const placed = [...sim.world.query(Building)].find((e) => !before.has(e));
  if (placed === undefined) throw new Error(`setup: building ${buildingType} was refused`);
  return placed;
}

export function programOf(sim: Simulation): DeepReadonly<MapAiStateData> {
  const carrier = mapAiEntity(sim.world, SEAT);
  if (carrier === null) throw new Error('the seat runs no program');
  return sim.world.get(carrier, MapAiState);
}

export function nodeOf(sim: Simulation, e: Entity): { hx: number; hy: number } {
  const at = sim.world.get(e, Position);
  return nodeOfPosition(at.x, at.y);
}

/** Step until `done` holds, at most `limit` ticks; whether it came to hold. */
export function runUntil(sim: Simulation, limit: number, done: () => boolean): boolean {
  for (let tick = 0; tick < limit; tick++) {
    if (done()) return true;
    sim.step();
  }
  return done();
}

export { CONDITION_ALWAYS };
