import { z } from 'zod';
import { VERTEX_PALETTE_ENTRIES } from '../../landscape/vertex-palette.js';

/** A row-major per-cell lane: one non-negative integer per map cell (length = width*height). */
export const CellLane = z.array(z.number().int().nonnegative());

/** A row-major per-cell lane of `vertexcolors` palette indices (`emvc`), 0 the neutral entry. */
export const TintLane = z.array(
  z
    .number()
    .int()
    .min(0)
    .max(VERTEX_PALETTE_ENTRIES - 1),
);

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

/** A row-major per-node roughness lane (`lmpr`), one value per half-cell node (length = width*height*4). */
export const RoughnessLane = z.array(z.number().int().min(0).max(ROUGHNESS_MAX));

/**
 * The ground-texture layer of a decoded map: the `empa`/`empb` per-cell lanes hold the map's final
 * per-triangle pattern choice, referenced through its own `eapd` pattern-name dictionary. A is the
 * top triangle of the diamond, B the bottom. Names join onto the extracted `GfxPattern` table by
 * `EditName`.
 */
export const TerrainGround = z.strictObject({
  /** The pattern `EditName`s this map uses (compacted from the map's `eapd` dictionary). */
  patterns: z.array(z.string()),
  /** Row-major per-cell index into {@link patterns} for triangle A (length = width*height). */
  a: CellLane,
  /** Row-major per-cell index into {@link patterns} for triangle B (length = width*height). */
  b: CellLane,
});
export type TerrainGround = z.infer<typeof TerrainGround>;

/**
 * The transition-overlay layer of a decoded map: the `emt1..emt4` per-cell u8 lanes, each a
 * per-triangle overlay pick. A lane value `v < 255` selects transition `⌊v/6⌋` from the map's `eatd`
 * dictionary and pair variant `v % 6` of its six `GfxCoords` pairs; `255` = no overlay. Names join
 * onto the extracted `GfxPatternTransition` table by `editName`.
 */
export const TerrainTransitions = z.strictObject({
  /** The map's `eatd` transition-name dictionary, verbatim (lane `⌊v/6⌋` indexes it positionally). */
  types: z.array(z.string()),
  /** Row-major per-cell `emt1` lane - layer 1 (topmost), triangle A. Raw u8; 255 = none. */
  a1: CellLane,
  /** Row-major per-cell `emt2` lane - layer 1 (topmost), triangle B. Raw u8; 255 = none. */
  b1: CellLane,
  /** Row-major per-cell `emt3` lane - layer 2 (under layer 1), triangle A. Raw u8; 255 = none. */
  a2: CellLane,
  /** Row-major per-cell `emt4` lane - layer 2 (under layer 1), triangle B. Raw u8; 255 = none. */
  b2: CellLane,
});
export type TerrainTransitions = z.infer<typeof TerrainTransitions>;

/** The player slots a map's owner lanes may name: the simulation's player seats. */
export const MAP_PLAYER_SLOTS = 16;

/**
 * The placed landscape objects of a decoded map: the `emla` lane is a half-cell (`2W x 2H`) grid of
 * indices into the map's `eald` object-name dictionary, kept here as the sparse list of placed
 * triples in row-major order. Names join onto the `LandscapeGfx` table.
 */
export const TerrainObjects = z.strictObject({
  /** The `[GfxLandscape]` `EditName`s this map places (compacted from the map's `eald` dictionary). */
  types: z.array(z.string()),
  /** Flat `[hx, hy, typeIndex]` triples in row-major half-cell order (length % 3 === 0). */
  placements: z.array(z.number().int().nonnegative()),
  /**
   * Per-placement object level from the `lmlv` lane, one entry per placement triple: 1-based and
   * counting up from the lowest state, while a type's `LandscapeGfx` `frames` lists are authored
   * highest-first, so consumers map `index = N − level` for a list count of N. Walls carry the
   * sentinel `100`; that and any other out-of-range value render the first (full) list. A chest
   * placement's entry is its chest-contents type instead (the original's chest types
   * 1..96), not a frame. Absent when the map was decoded without the lane, which renders the full state.
   * Direction pinned by observation against the screenshot corpus.
   */
  levels: z.array(z.number().int().nonnegative()).optional(),
  /**
   * Per-placement authored owner from the `lmlp` lane, parallel to `placements`: a player slot below
   * {@link MAP_PLAYER_SLOTS} (0..12 observed), or `null` for the raw 255 neutral sentinel. Absent only when
   * the source map lacks `lmlp`. Player colour is a separate roster property and is deliberately not
   * represented here.
   */
  owners: z
    .array(
      z
        .number()
        .int()
        .nonnegative()
        .max(MAP_PLAYER_SLOTS - 1)
        .nullable(),
    )
    .optional(),
});
export type TerrainObjects = z.infer<typeof TerrainObjects>;
