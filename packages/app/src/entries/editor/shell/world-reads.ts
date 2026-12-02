import type { ScriptDocument, UnitId } from '@open-northland/data/map-format';
import { entityById } from '@open-northland/sim';
import { isBuilding } from '../../../game/snapshot/index.js';
import type { Tile } from '../../../view/picking.js';
import { hexAt } from '../layers/hexes.js';
import type { Thing } from '../stages/objects/select/hit.js';
import type { RoadBlocker } from '../stages/terrain/road-blockers.js';
import { laysRoad } from '../stages/terrain/road-marks.js';
import { createWorldUnits } from '../view/world-units.js';
import type { ShellWorld } from './index.js';

export interface WorldReadsDeps {
  /** The editor world as the view now shows it. */
  readonly world: () => ShellWorld;
  /** The documents' units of the scope shown, which the world's entities stand as. */
  readonly units: () => ScriptDocument['units'];
  /** The world entity of a building, settler, vehicle or signpost drawn front-most under a client point,
   *  `leastPx` px or more on the screen; null for none. */
  readonly unitEntityAt: (clientX: number, clientY: number, leastPx?: number) => number | null;
  /** The node of the landscape object drawn front-most under a client point, of a picture `leastPx` px or
   *  more on the screen; null for none. */
  readonly objectAt: (clientX: number, clientY: number, leastPx?: number) => Tile | null;
  /** How many nodes a row of the map's half-cell lattice holds. */
  readonly nodeWidth: () => number;
}

/** What the world the view shows holds on a node or under a client point, as the stages' tools ask. */
export interface WorldReads {
  /** What keeps the game from laying a road on a node; null where a walker may stand, so the road lies. */
  roadBlocker(node: Tile): RoadBlocker | null;
  /** The material the hex line names at a node, or null on a map it names no ground of. */
  materialAt(node: Tile): string | null;
  /** The name of the building whose walls stand on node `(hx, hy)`, null for none. */
  buildingAt(hx: number, hy: number): string | null;
  /** The building whose walls stand on a node, by an index into the node lanes; null for none. */
  buildingOn(node: number): UnitId | null;
  /** The unit of the documents drawn front-most under a client point; null for none. */
  unitAt(clientX: number, clientY: number): UnitId | null;
  /** The unit of the documents entity `id` stands as; null for an entity no unit places. */
  unitOfEntity(id: number): UnitId | null;
  /** Whether a settler can walk node `(hx, hy)`. */
  walkable(hx: number, hy: number): boolean;
  /** The unit, else the landscape object, drawn front-most under a client point, of a picture `leastPx`
   *  px or more on the screen; null for none. */
  thingAt(clientX: number, clientY: number, leastPx: number): Thing | null;
}

export function createWorldReads(deps: WorldReadsDeps): WorldReads {
  const worldUnits = createWorldUnits(deps.units);
  return {
    roadBlocker(node) {
      const { hexes, hexNames } = deps.world();
      if (laysRoad(hexes.facts[node.row * hexes.width + node.col] ?? 0)) return null;
      const taker = hexAt(hexes, node.col, node.row)?.taker ?? null;
      return taker === null ? 'other' : hexNames.kind(taker);
    },
    materialAt: (node) => deps.world().hexNames.material(node.col, node.row),
    buildingAt(hx, hy) {
      const { hexes, snapshot, hexNames } = deps.world();
      const taker = hexAt(hexes, hx, hy)?.taker;
      const thing = taker?.kind === 'entity' ? entityById(snapshot, taker.id) : undefined;
      if (taker == null || thing === undefined || !isBuilding(thing)) return null;
      return hexNames.thing(taker)?.name ?? null;
    },
    buildingOn(node) {
      const { hexes, snapshot } = deps.world();
      const hex = hexAt(hexes, node % hexes.width, Math.floor(node / hexes.width));
      if (hex?.take !== 'blocks' || hex.taker?.kind !== 'entity') return null;
      const unit = worldUnits.unitOf(snapshot, hex.taker.id);
      return unit?.kind === 'building' ? unit.id : null;
    },
    unitAt(clientX, clientY) {
      const entity = deps.unitEntityAt(clientX, clientY);
      return entity === null ? null : (worldUnits.unitOf(deps.world().snapshot, entity)?.id ?? null);
    },
    unitOfEntity: (id) => worldUnits.unitOf(deps.world().snapshot, id)?.id ?? null,
    walkable(hx, hy) {
      const state = hexAt(deps.world().hexes, hx, hy)?.state;
      return state === 'build' || state === 'walk';
    },
    thingAt(x, y, leastPx) {
      const entity = deps.unitEntityAt(x, y, leastPx);
      const unit = entity === null ? null : worldUnits.unitOf(deps.world().snapshot, entity);
      if (unit !== null) return { kind: 'unit', id: unit.id };
      const node = deps.objectAt(x, y, leastPx);
      return node === null ? null : { kind: 'landscape', node: node.row * deps.nodeWidth() + node.col };
    },
  };
}
