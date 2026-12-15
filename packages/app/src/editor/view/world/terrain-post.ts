import type { SubMapId } from '@open-northland/data';
import { HALF_CELLS_PER_CELL, type NodeBox } from '@open-northland/data';
import {
  type Bounds,
  cellBoxOf,
  DICTIONARY_PARTS,
  type EditorTerrain,
  emptyBounds,
  type FishShoal,
  include,
  isEmpty,
  type LanePatch,
  lanePatchOf,
  type MapModel,
  nodeBoxOf,
  scopeOf,
  TERRAIN_LANES,
  type TerrainChanges,
  type TerrainDictionary,
  type TerrainLane,
  type TerrainNames,
  writeLanePatch,
} from '@open-northland/editor/model';
import type { TerrainCellBox } from '@open-northland/map-format';

/**
 * The terrain of the main map or a sub-map as it crosses to the world's worker: whole when the map opens, then what
 * changed since the post before, so an edit's post costs the boxes it changed and not the map.
 */
export type TerrainPost =
  | { readonly kind: 'whole'; readonly terrain: EditorTerrain }
  | {
      readonly kind: 'patch';
      readonly lanes: readonly LanePatch[];
      /** Each dictionary that gained or lost names, whole. */
      readonly names: Partial<TerrainNames>;
      /** The shoals, whole, when they changed; null otherwise. */
      readonly fish: readonly FishShoal[] | null;
    };

/** The buffers of a post that move to the worker instead of being copied: a patch's own rows. */
export function transferablesOf(post: TerrainPost): ArrayBuffer[] {
  return post.kind === 'whole' ? [] : post.lanes.map((patch) => patch.values.buffer as ArrayBuffer);
}

/** What the terrain of one scope changed in since it was last taken. */
export interface TerrainOutbox {
  /** The terrain's changes since the take before, the whole terrain the first time; null when nothing
   *  changed. */
  take(): TerrainPost | null;
  dispose(): void;
}

export function createTerrainOutbox(model: MapModel, subMap: SubMapId | null): TerrainOutbox {
  const scope = scopeOf(model, subMap);
  let whole = true;
  /** Each changed lane's row length and the box it changed in. */
  const boxes = new Map<TerrainLane, { readonly stride: number; readonly bounds: Bounds }>();
  const renamed = new Set<TerrainDictionary>();
  let fished = false;
  const boundsOf = (lane: TerrainLane, stride: number): Bounds => {
    let box = boxes.get(lane);
    if (box === undefined) {
      box = { stride, bounds: emptyBounds() };
      boxes.set(lane, box);
    }
    return box.bounds;
  };
  const stop = model.listen((change) => {
    if (change.subMap !== subMap) return;
    // A terrain put in place whole, as a resize does, crosses whole again.
    if (change.kind === 'terrain') {
      whole = true;
      boxes.clear();
      renamed.clear();
      fished = false;
    }
    // Until the whole terrain is taken, it holds every change.
    if (whole) return;
    if (change.kind === 'names') renamed.add(change.dictionary);
    else if (change.kind === 'fish') fished = true;
    else if (change.kind === 'cells') {
      const { minCol, maxCol, minRow, maxRow } = change.box;
      include(boundsOf(change.lane, scope.terrain.width), minCol, maxCol, minRow, maxRow);
    } else if (change.kind === 'nodes') {
      const { minHx, maxHx, minHy, maxHy } = change.box;
      include(boundsOf(change.lane, scope.terrain.width * HALF_CELLS_PER_CELL), minHx, maxHx, minHy, maxHy);
    }
  });
  return {
    take() {
      const { terrain } = scope;
      if (whole) {
        whole = false;
        return { kind: 'whole', terrain };
      }
      if (boxes.size === 0 && renamed.size === 0 && !fished) return null;
      const lanes = [...boxes].map(([lane, { stride, bounds }]) =>
        lanePatchOf(terrain.lanes, lane, stride, bounds),
      );
      const names: Partial<Record<TerrainDictionary, readonly string[]>> = {};
      for (const dictionary of renamed) names[dictionary] = [...terrain.names[dictionary]];
      const fish = fished ? [...terrain.fish] : null;
      boxes.clear();
      renamed.clear();
      fished = false;
      return { kind: 'patch', lanes, names, fish };
    },
    dispose: stop,
  };
}

/** `terrain`, the copy a `whole` post gave, with a later patch written into its lanes. */
export function patchedTerrain(
  terrain: EditorTerrain,
  post: Extract<TerrainPost, { readonly kind: 'patch' }>,
): EditorTerrain {
  for (const patch of post.lanes) writeLanePatch(terrain.lanes, patch);
  return { ...terrain, names: { ...terrain.names, ...post.names }, fish: post.fish ?? terrain.fish };
}

/** Where a patch changed the terrain, for lowering it again: its cell lanes and its node lanes but the
 *  objects', and whether it changed the landscape objects. */
export interface LoweredChange {
  readonly cells: TerrainCellBox | null;
  readonly nodes: NodeBox | null;
  readonly objects: boolean;
  /** The lanes the patch wrote and the dictionaries it changed. */
  readonly changes: TerrainChanges;
}

export function loweredChangeOf(post: Extract<TerrainPost, { readonly kind: 'patch' }>): LoweredChange {
  const names = Object.keys(post.names) as TerrainDictionary[];
  let objects = names.some((dictionary) => DICTIONARY_PARTS[dictionary] === 'objects');
  const cells = emptyBounds();
  const nodes = emptyBounds();
  for (const { lane, minX, maxX, minY, maxY } of post.lanes) {
    const { grid, part } = TERRAIN_LANES[lane];
    if (part === 'objects') objects = true;
    else include(grid === 'cells' ? cells : nodes, minX, maxX, minY, maxY);
  }
  return {
    cells: isEmpty(cells) ? null : cellBoxOf(cells),
    nodes: isEmpty(nodes) ? null : nodeBoxOf(nodes),
    objects,
    changes: { lanes: new Set(post.lanes.map(({ lane }) => lane)), names: new Set(names) },
  };
}
