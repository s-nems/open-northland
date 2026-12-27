import { HALF_CELLS_PER_CELL } from '@open-northland/data';

/** A map's 1:1 per-triangle ground: pattern `EditName`s plus each cell's two triangle picks as
 *  indices into them. */
export interface SceneGround {
  readonly patterns: readonly string[];
  /** Row-major per-cell index into {@link patterns} for triangle A (△ from the cell's centre node
   *  down to the SW/SE-below centres - `../terrain/tessellation.js` `triangleANodes`). */
  readonly a: ArrayLike<number>;
  /** Row-major per-cell index into {@link patterns} for triangle B (▽ across to the E centre -
   *  `../terrain/tessellation.js` `triangleBNodes`). */
  readonly b: ArrayLike<number>;
}

/**
 * A map's per-triangle transition overlays: the map's transition records plus four per-cell lanes -
 * `a1`/`b1` are layer 1 (topmost) for triangles A/B, `a2`/`b2` layer 2 - whose values pick a record
 * and pair variant as `transitionRef` (`@open-northland/map-format`) reads them, 0 none.
 */
export interface SceneTransitions {
  readonly types: readonly string[];
  readonly a1: ArrayLike<number>;
  readonly b1: ArrayLike<number>;
  readonly a2: ArrayLike<number>;
  readonly b2: ArrayLike<number>;
}

/** The terrain grid the snapshot is positioned over: a map's ground, or a synthetic grid's typeIds. */
export interface SceneTerrain {
  readonly width: number;
  readonly height: number;
  /** A synthetic grid's row-major landscape typeId per cell, length `width*height`, drawn through the
   *  approximated per-typeId patterns; a map draws its {@link ground} instead. */
  readonly typeIds?: readonly number[];
  /** A map's 1:1 per-triangle ground patterns. */
  readonly ground?: SceneGround;
  /** A map's per-triangle transition overlays. */
  readonly transitions?: SceneTransitions;
  /**
   * A map's per-cell terrain height (row-major, length `width*height`, 0..255). It lifts the ground
   * mesh and every projected item; absent → flat.
   */
  readonly elevation?: ArrayLike<number>;
  /**
   * A map's per-cell slope shade (row-major, length `width*height`, u8 with 127 = neutral). The ground
   * mesh consumes it per fragment as luminance × value/127 - slope light and shadow plus the
   * fade-to-black map border; absent → unshaded.
   */
  readonly brightness?: ArrayLike<number>;
  /** A map's road kinds; absent, every road is the game's own stone road. */
  readonly roadKinds?: SceneRoadKinds;
}

/**
 * The road kind of each node of the `2W x 2H` half-cell lattice, row-major: an index into `names`, the
 * kinds' ground patterns (`overlay road earth`), and a value naming none for the stone road. It plays
 * only where a road lies. The caller owns the lane and reports a change in place through
 * `WorldRenderer.updateRoadKinds`.
 */
export interface SceneRoadKinds {
  readonly names: readonly string[];
  readonly kinds: ArrayLike<number>;
}

/** The lane value of the stone road in a lane built here: past the most names a map holds. */
const STONE_ROAD_KIND = 0xffff;

/** A map file's road kinds, a list of the nodes not stone, as a lane. */
function roadKindLane(
  width: number,
  height: number,
  stored: {
    readonly names: readonly string[];
    readonly nodes: readonly number[];
    readonly values: readonly number[];
  },
): SceneRoadKinds {
  const kinds = new Uint16Array(width * HALF_CELLS_PER_CELL * height * HALF_CELLS_PER_CELL).fill(
    STONE_ROAD_KIND,
  );
  for (const [at, node] of stored.nodes.entries()) kinds[node] = stored.values[at] ?? STONE_ROAD_KIND;
  return { names: stored.names, kinds };
}

/** Re-view a loaded map or a synthetic cell grid as the render shape, keeping only the lanes it draws.
 *  The optional lanes accept an explicit `undefined`. */
export function terrainMapToScene(map: {
  readonly width: number;
  readonly height: number;
  readonly typeIds?: readonly number[] | undefined;
  readonly ground?: SceneGround | undefined;
  readonly transitions?: SceneTransitions | undefined;
  readonly elevation?: ArrayLike<number> | undefined;
  readonly brightness?: ArrayLike<number> | undefined;
  readonly roadKinds?:
    | {
        readonly names: readonly string[];
        readonly nodes: readonly number[];
        readonly values: readonly number[];
      }
    | undefined;
}): SceneTerrain {
  return {
    width: map.width,
    height: map.height,
    ...(map.typeIds !== undefined ? { typeIds: map.typeIds } : {}),
    ...(map.ground !== undefined ? { ground: map.ground } : {}),
    ...(map.transitions !== undefined ? { transitions: map.transitions } : {}),
    ...(map.elevation !== undefined ? { elevation: map.elevation } : {}),
    ...(map.brightness !== undefined ? { brightness: map.brightness } : {}),
    ...(map.roadKinds !== undefined ? { roadKinds: roadKindLane(map.width, map.height, map.roadKinds) } : {}),
  };
}
