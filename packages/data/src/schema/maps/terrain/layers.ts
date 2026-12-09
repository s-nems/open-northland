/**
 * The widest walking-roughness value a node can carry: the engine reads the `lmpr` byte back out of a
 * 4-bit field of its packed node word (`(word >> 3) & 0xf`). The owned corpus uses 0..5.
 */
export const ROUGHNESS_MAX = 15;

/**
 * The walking resistance of a road node, whatever ground lies under it. Original behavior: a road
 * rewrites the node's resistance, which every reader of the value then sees (step pace, shoe wear, a
 * vehicle's ground class, the route search), and every authored `lmro` road node holds 1 in `lmpr`.
 */
export const ROAD_RESISTANCE = 1;

/**
 * The `embr` brightness of flat ground, the value that leaves a texel unchanged. Measured, not
 * assumed: the flat-ground histogram peaks at 127 and the corpus regression resolves 1/slope = 127.3
 * with ~zero intercept.
 */
export const BRIGHTNESS_NEUTRAL = 127;
/** The brightest `embr` value, the top of its byte. */
export const SHADE_MAX = 255;

/**
 * A map's ground: each cell's final pattern for its top triangle (A) and bottom triangle (B), as an
 * index into the map's own `patterns`, which join onto the extracted `GfxPattern` table by `EditName`.
 */
export interface TerrainGround {
  readonly patterns: readonly string[];
  /** Row-major per-cell index into {@link patterns} for triangle A (length = width*height). */
  readonly a: readonly number[];
  /** Row-major per-cell index into {@link patterns} for triangle B (length = width*height). */
  readonly b: readonly number[];
}

/**
 * A map's transition overlays, up to two layers per triangle. A value `v` above 0 selects record
 * `⌊(v - 1) / 6⌋` of {@link types} and pair variant `(v - 1) % 6` of its six `GfxCoords` pairs; 0 draws
 * no overlay. Names join onto the extracted `GfxPatternTransition` table by `editName`.
 */
export interface TerrainTransitions {
  /** The map's transition records, by `GfxPatternTransition.editName`. */
  readonly types: readonly string[];
  /** Row-major per-cell layer 1 (topmost), triangle A. */
  readonly a1: readonly number[];
  /** Row-major per-cell layer 1 (topmost), triangle B. */
  readonly b1: readonly number[];
  /** Row-major per-cell layer 2 (under layer 1), triangle A. */
  readonly a2: readonly number[];
  /** Row-major per-cell layer 2 (under layer 1), triangle B. */
  readonly b2: readonly number[];
}

/** The player slots a map's owner lanes may name: the simulation's player seats. */
export const MAP_PLAYER_SLOTS = 20;

/** An object's level, as its landscape class reads it (MAP-FORMAT.md "Terrain document"); no class
 *  takes 0. */
export const MIN_OBJECT_LEVEL = 1;
export const MAX_OBJECT_LEVEL = 255;

/** A placements lane is a flat run of `[hx, hy, typeIndex]` triples. */
export const PLACEMENT_STRIDE = 3;

/**
 * A map's landscape objects as placed triples in row-major half-cell order, typed by the map's own
 * `types` (`[GfxLandscape]` EditNames, which join onto the `LandscapeGfx` table), with a level and an
 * owner per placement.
 */
export interface TerrainObjects {
  readonly types: readonly string[];
  /** Flat `[hx, hy, typeIndex]` triples (length % {@link PLACEMENT_STRIDE} === 0). */
  readonly placements: readonly number[];
  /**
   * Per-placement object level: 1-based and counting up from the lowest state, while a type's
   * `LandscapeGfx` `frames` lists are authored highest-first, so consumers map `index = N − level` for
   * a list count of N. Walls carry the sentinel `100`; that and any other out-of-range value render
   * the first (full) list. A chest's entry is the number of its contents type instead (`CHEST_TYPES`),
   * not a frame. Direction pinned by observation against the screenshot corpus. A lowered
   * map always carries it; absent, every placement renders its full state.
   */
  readonly levels?: readonly number[] | undefined;
  /** Per-placement owner, a player slot below {@link MAP_PLAYER_SLOTS}, or null for a neutral object;
   *  absent, every object is neutral. Player colour is a roster property and is not represented here. */
  readonly owners?: readonly (number | null)[] | undefined;
  /** Per-placement tint the object's picture is multiplied by, a colour (`NEUTRAL_TINT` untinted);
   *  absent when no object is tinted. Only the renderer reads it. */
  readonly tints?: readonly number[] | undefined;
  /** Per-placement flag marking a mine deposit as inexhaustible; absent when no deposit is infinite. */
  readonly infinite?: readonly boolean[] | undefined;
}
