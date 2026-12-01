import { z } from 'zod';
import { boundedLists, MAX_REFUSED_ENTRIES } from './bounded.js';
import { documentHeader } from './header.js';
import { LANE_ENCODINGS, type Lane } from './lanes.js';
import { MAX_DICTIONARY_NAMES, MAX_TRANSITION_RECORDS } from './terrain-lanes.js';
import { MAX_NAME_CHARS } from './values.js';

/** The longest side of a map, in cells. */
const MAX_MAP_SIDE = 1024;
/** The most fish swarms a terrain document lists: the records of the original map file's fish table,
 *  which the fullest shipped maps fill. */
export const MAX_FISH_SWARMS = 500;
/** The most fish one swarm holds. */
export const MAX_FISH_PER_SWARM = 30;

/** A lane as stored; `decodeTerrain` checks its bytes, length and values. */
const StoredLane = z.strictObject({
  encoding: z.enum(LANE_ENCODINGS),
  data: z.string(),
}) satisfies z.ZodType<Lane>;
/** A name dictionary that a lane indexes: each name once. It names as many repeats as a list may
 *  have wrong entries and looks no further. */
const names = (max: number) =>
  z
    .array(z.string().max(MAX_NAME_CHARS))
    .max(max)
    .superRefine((list, context) => {
      const seen = new Set<string>();
      let repeats = 0;
      for (const [index, name] of list.entries()) {
        if (seen.has(name)) {
          context.addIssue({ code: 'custom', message: `repeats the name "${name}"`, path: [index] });
          if (++repeats === MAX_REFUSED_ENTRIES) return;
        }
        seen.add(name);
      }
    });
const Names = names(MAX_DICTIONARY_NAMES);
const side = z.number().int().min(1).max(MAX_MAP_SIDE);

/**
 * The map's ground, heights, overlays and landscape objects. Cell lanes are row-major over the
 * `width x height` grid; node sets index the `2W x 2H` half-cell lattice row-major. Ground and
 * transitions are baked: the game draws what they hold, whatever rule wrote them. Every set is
 * present, an empty one as an empty lane; `tints` is the one lane a document may leave out.
 */
export const TerrainDocument = boundedLists(
  z.strictObject({
    header: documentHeader('terrain'),
    width: side,
    height: side,
    /** Editor-only: the ground material at each cell's vertex, the corner `elevation` lifts, by
     *  `GfxPattern` edit group name. */
    materials: z.strictObject({ names: Names, cells: StoredLane }),
    /** The pattern of each cell's top (a) and bottom (b) triangle, by `GfxPattern.editName`. */
    ground: z.strictObject({ patterns: Names, a: StoredLane, b: StoredLane }),
    /** Up to two overlay layers per triangle, a1/b1 over a2/b2, by `GfxPatternTransition.editName`. */
    transitions: z.strictObject({
      records: names(MAX_TRANSITION_RECORDS),
      a1: StoredLane,
      b1: StoredLane,
      a2: StoredLane,
      b2: StoredLane,
    }),
    elevation: StoredLane,
    /** The `vertexcolors` palette index of each cell, 0 untinted; written only when a cell is tinted. */
    tints: StoredLane.optional(),
    /** Cells whose slope shade differs from the shading rule: imported deviations and hand picks. */
    shade: z.strictObject({ cells: StoredLane, values: StoredLane }),
    /** Nodes whose walking roughness differs from the roughness rule. */
    roughness: z.strictObject({ nodes: StoredLane, values: StoredLane }),
    /** The nodes the painted road covers. */
    roads: z.strictObject({ nodes: StoredLane }),
    /** Trees, stones, deposits, crops, decor, shore waves, walls and gates: one per node, typed by
     *  `[GfxLandscape]` EditName; only walls and gates carry an owner. */
    objects: z.strictObject({
      types: Names,
      nodes: StoredLane,
      type: StoredLane,
      /** 1..255, read by the object's landscape class: a growth stage, a deposit's fill, a chest's
       *  contents type, a pile's unit count, a wall's condition. */
      level: StoredLane,
      owners: z.strictObject({ nodes: StoredLane, seats: StoredLane }),
    }),
    /** Fish swarms at nodes; each belongs to the water of the computed continent at its node. */
    fish: z
      .array(
        z.strictObject({
          hx: z.number().int(),
          hy: z.number().int(),
          count: z.number().int().min(1).max(MAX_FISH_PER_SWARM),
        }),
      )
      .max(MAX_FISH_SWARMS),
    /** Editor-only: the cells whose transition overlays the author picked by hand. */
    picks: z.strictObject({ transitions: StoredLane }),
  }),
);
export type TerrainDocument = z.infer<typeof TerrainDocument>;
