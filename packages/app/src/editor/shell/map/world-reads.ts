import type { ScriptDocument } from '@open-northland/map-format';
import { entityById } from '@open-northland/sim';
import { isBuilding } from '@open-northland/world/game/snapshot/index';
import { hexAt } from '../../layers/hexes.js';
import type { ObjectsMap } from '../../stages/objects/map.js';
import type { Thing } from '../../stages/objects/select/hit.js';
import { laysRoad } from '../../stages/terrain/road-marks.js';
import type { TerrainMap } from '../../stages/terrain/stage.js';
import { createWorldUnits } from '../../view/world-units.js';
import type { EditorShellDeps } from '../index.js';
import type { MapJumpDeps } from './jump.js';

export interface WorldReadsDeps extends Pick<EditorShellDeps, 'world' | 'unitEntityAt' | 'objectAt'> {
  /** The documents' units of the scope shown, which the world's entities stand as. */
  readonly units: () => ScriptDocument['units'];
  /** How many nodes a row of the map's half-cell lattice holds. */
  readonly nodeWidth: () => number;
}

/** What the world the view shows holds on a node or under a client point, as the stages' tools ask. */
export type WorldReads = Pick<TerrainMap, 'roadBlocker' | 'materialAt'> &
  Pick<ObjectsMap, 'buildingAt' | 'buildingOn' | 'unitAt' | 'unitOfEntity' | 'walkable'> &
  Pick<MapJumpDeps<Thing>, 'thingAt'>;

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
    unitAt(clientX, clientY, only) {
      const entity = deps.unitEntityAt(clientX, clientY, 0, only);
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
