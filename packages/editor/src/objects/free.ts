import type { ScriptDocument } from '@open-northland/data/map-format';
import { type EditorTerrain, IN_SET, type MapScopeModel, NO_OBJECT } from '../model/index.js';
import { unitNodes } from './herd.js';
import type { GroundCover } from './landscape.js';
import { nodeIndex, onLattice } from './nodes.js';

/** What keeps a landscape object off a node besides its ground: another object, a unit (a person, an
 *  animal, a vehicle, a signpost or a building's own node), a building's walls or the road. A player's
 *  start is its headquarters, a building. */
export type NodeTaker = 'object' | 'unit' | 'building' | 'road';

/** Whether a building's walls stand on node `(hx, hy)` in the world the view shows. */
export type BuildingAt = (hx: number, hy: number) => boolean;

/** Answers whether a node of a scope is free for a landscape object. */
export interface FreeNodes {
  /** What takes node `(hx, hy)`, or null where a landscape object may stand; with `overObject`, what
   *  takes it besides the landscape object there, for one that stands over it. */
  takerAt(hx: number, hy: number, overObject?: boolean): NodeTaker | null;
}

/**
 * The one answer of the Objects stage's tools whether a node is free for a landscape object: no object,
 * unit, building wall or road stands there. It reads the units' nodes again once the script or the
 * terrain is another document; a node costs a look in each lane and `buildingAt`.
 */
export function freeNodes(scope: MapScopeModel, buildingAt: BuildingAt): FreeNodes {
  let units: {
    readonly script: ScriptDocument;
    readonly terrain: EditorTerrain;
    readonly nodes: ReadonlySet<number>;
  } | null = null;
  return {
    takerAt(hx, hy, overObject = false) {
      // Read live: a resize puts another terrain and script in the scope.
      const { terrain, script } = scope;
      if (!onLattice(terrain, hx, hy)) return null;
      const node = nodeIndex(terrain, hx, hy);
      if (!overObject && terrain.lanes.objectType[node] !== NO_OBJECT) return 'object';
      if (units?.script !== script || units.terrain !== terrain)
        units = { script, terrain, nodes: unitNodes(terrain, script.units) };
      if (units.nodes.has(node)) return 'unit';
      if (buildingAt(hx, hy)) return 'building';
      return terrain.lanes.roads[node] === IN_SET ? 'road' : null;
    },
  };
}

/** `free`'s answer for a landscape object that takes the objects of `cover` off its node, as one placed
 *  over what it replaces: such a node counts free of its object. */
export function freeOver(free: FreeNodes, scope: MapScopeModel, cover: GroundCover): FreeNodes {
  return {
    takerAt(hx, hy, overObject = false) {
      const { terrain } = scope;
      const type = onLattice(terrain, hx, hy)
        ? (terrain.lanes.objectType[nodeIndex(terrain, hx, hy)] ?? NO_OBJECT)
        : NO_OBJECT;
      const covered = type !== NO_OBJECT && cover.has(terrain.names.objects[type] ?? '');
      return free.takerAt(hx, hy, overObject || covered);
    },
  };
}
