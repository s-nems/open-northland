import type { SubMapId } from '@open-northland/data';
import { HALF_CELLS_PER_CELL } from '@open-northland/data';
import {
  type Bounds,
  cellBoxOf,
  DICTIONARY_PARTS,
  type EditorTerrain,
  emptyBounds,
  type FishShoal,
  include,
  isEmpty,
  type MapModel,
  nodeBoxOf,
  scopeOf,
  TERRAIN_LANES,
  type TerrainDictionary,
  type TerrainLane,
  type TerrainLanes,
  type TerrainNames,
} from '@open-northland/editor/model';
import type { TerrainChange } from '@open-northland/map-format';

/** The rows of one lane's changed box: `values` holds columns `minX..maxX` of rows `minY..maxY`, row
 *  after row, in the lane's own typed array; `stride` is the lane's row length, in cells or in nodes. */
export interface LanePatch {
  readonly lane: TerrainLane;
  readonly stride: number;
  readonly minX: number;
  readonly maxX: number;
  readonly minY: number;
  readonly maxY: number;
  readonly values: TerrainLanes[TerrainLane];
}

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
  const rowsOf = (lane: TerrainLane, stride: number, { minX, maxX, minY, maxY }: Bounds): LanePatch => {
    const from = scope.terrain.lanes[lane];
    const columns = maxX - minX + 1;
    const values = from.slice(0, columns * (maxY - minY + 1));
    for (let y = minY; y <= maxY; y++) {
      values.set(from.subarray(y * stride + minX, y * stride + maxX + 1), (y - minY) * columns);
    }
    return { lane, stride, minX, maxX, minY, maxY, values };
  };
  return {
    take() {
      const { terrain } = scope;
      if (whole) {
        whole = false;
        return { kind: 'whole', terrain };
      }
      if (boxes.size === 0 && renamed.size === 0 && !fished) return null;
      const lanes = [...boxes].map(([lane, { stride, bounds }]) => rowsOf(lane, stride, bounds));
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
  for (const { lane, stride, minX, maxX, minY, maxY, values } of post.lanes) {
    const to = terrain.lanes[lane];
    const columns = maxX - minX + 1;
    for (let y = minY; y <= maxY; y++) {
      to.set(values.subarray((y - minY) * columns, (y - minY + 1) * columns), y * stride + minX);
    }
  }
  return { ...terrain, names: { ...terrain.names, ...post.names }, fish: post.fish ?? terrain.fish };
}

/** Where a patch changed the terrain's cell lanes and its node lanes, for lowering it again; null when
 *  it changed the landscape objects, which only a whole lowering takes in. */
export function loweredChangeOf(
  post: Extract<TerrainPost, { readonly kind: 'patch' }>,
): TerrainChange | null {
  const names = Object.keys(post.names) as TerrainDictionary[];
  if (names.some((dictionary) => DICTIONARY_PARTS[dictionary] === 'objects')) return null;
  const cells = emptyBounds();
  const nodes = emptyBounds();
  for (const { lane, minX, maxX, minY, maxY } of post.lanes) {
    const { grid, part } = TERRAIN_LANES[lane];
    if (part === 'objects') return null;
    include(grid === 'cells' ? cells : nodes, minX, maxX, minY, maxY);
  }
  return {
    cells: isEmpty(cells) ? null : cellBoxOf(cells),
    nodes: isEmpty(nodes) ? null : nodeBoxOf(nodes),
  };
}
