import { ChestType, MAX_NAME_CHARS, MapPoint } from '@open-northland/data';
import { z } from 'zod';
import { boundedLists, MAX_REFUSED_ENTRIES } from '../bounded.js';
import { setOf } from '../canonical.js';
import { documentHeader } from '../header.js';
import { MAX_DICTIONARY_NAMES, MAX_TRANSITION_RECORDS } from './decoded.js';
import { GAP_CODING, type IndexSet, LANE_ENCODINGS, type Lane } from './lanes.js';

/** The longest side of a map, in cells. */
const MAX_MAP_SIDE = 1024;
/** The most fish swarms a terrain document lists: the records of the original map file's fish table,
 *  which the fullest shipped maps fill. */
export const MAX_FISH_SWARMS = 500;
/** The most fish one swarm holds. */
export const MAX_FISH_PER_SWARM = 30;

/** A lane as stored; `decodeTerrain` checks its bytes, length and values. A lane of values takes no
 *  `coding`. */
const StoredLane = z.strictObject({
  encoding: z.enum(LANE_ENCODINGS),
  data: z.string(),
}) satisfies z.ZodType<Lane>;
/** A set of ascending indexes as stored: a lane of their gaps, which says so. */
const StoredSet = z.strictObject({
  encoding: z.enum(LANE_ENCODINGS),
  coding: z.literal(GAP_CODING),
  data: z.string(),
}) satisfies z.ZodType<IndexSet>;
/** A name dictionary that a lane indexes: each name once, none empty. It names as many repeats as a
 *  list may have wrong entries and looks no further. */
const names = (max: number) =>
  z
    .array(z.string().min(1).max(MAX_NAME_CHARS))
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
/** One overlay layer: the transition of each cell's top (a) and bottom (b) triangle. */
const TransitionLayer = z.strictObject({ a: StoredLane, b: StoredLane });
const side = z.number().int().min(1).max(MAX_MAP_SIDE);
/** What the chest object on a node hands out, by its `CHEST_TYPES` name. */
const ChestContents = z.strictObject({ hx: MapPoint, hy: MapPoint, contents: ChestType });

/**
 * The map's ground, heights, overlays and landscape objects. Cell lanes are row-major over the
 * `width x height` grid; node sets index the `2W x 2H` half-cell lattice row-major. Ground and
 * transitions are baked: the game draws what they hold, whatever rule wrote them. Every set is
 * present, an empty one as an empty lane; `tints` and `roads.kinds` are the lanes a document may leave out.
 * {@link TerrainDocument} bounds its lists.
 */
export const TerrainShape = z.strictObject({
  header: documentHeader('terrain'),
  width: side,
  height: side,
  /** Editor-only: the ground material at each cell's vertex, the corner `elevation` lifts, by
   *  `GfxPattern` edit group name. */
  materials: z.strictObject({ names: Names, cells: StoredLane }),
  /** The pattern of each cell's top (a) and bottom (b) triangle, by `GfxPattern.editName`. */
  ground: z.strictObject({ names: Names, a: StoredLane, b: StoredLane }),
  /** Two overlay layers per triangle, the first over the second, by `GfxPatternTransition.editName`. */
  transitions: z.strictObject({
    names: names(MAX_TRANSITION_RECORDS),
    layers: z.tuple([TransitionLayer, TransitionLayer]),
  }),
  elevation: StoredLane,
  /** The `vertexcolors` palette index of each cell, 0 untinted; written only when a cell is tinted. */
  tints: StoredLane.optional(),
  /** Cells whose slope shade differs from the shading rule: imported deviations and hand picks. */
  shade: z.strictObject({ cells: StoredSet, values: StoredLane }),
  /** Nodes whose walking roughness differs from the roughness rule. */
  roughness: z.strictObject({ nodes: StoredSet, values: StoredLane }),
  /** The nodes the painted road covers. `kinds` names the road kind of each road node that is not the
   *  game's own stone road, by the `GfxPattern` EditName of its ground (`overlay road <kind>`); only
   *  the renderer reads it, and a document without it is all stone. */
  roads: z.strictObject({
    nodes: StoredSet,
    kinds: z.strictObject({ names: Names, nodes: StoredSet, values: StoredLane }).optional(),
  }),
  /** Trees, stones, deposits, crops, decor, shore waves, chests, walls and gates: one per node, typed by
   *  `[GfxLandscape]` EditName; only walls and gates carry an owner, only chests their contents. */
  objects: z.strictObject({
    names: Names,
    nodes: StoredSet,
    types: StoredLane,
    /** 1..255, read by the object's landscape class: a growth stage, a deposit's fill, a pile's unit
     *  count, a wall's condition. */
    levels: StoredLane,
    owners: z.strictObject({ nodes: StoredSet, seats: StoredLane }),
    /** The colour of each tinted object, by its node: a `vertexcolors` palette index 1..255 that
     *  multiplies the object's picture as the same entry multiplies the ground; only the renderer reads
     *  it. Left out when no object is tinted. */
    tints: z.strictObject({ nodes: StoredSet, values: StoredLane }).optional(),
    /** The contents of each chest, by its node, in node order. */
    chests: setOf(
      ChestContents,
      (chest) => chest.hy,
      (chest) => chest.hx,
    ),
  }),
  /** Fish swarms at nodes; each belongs to the water of the computed continent at its node. */
  fish: z
    .array(
      z.strictObject({
        hx: MapPoint,
        hy: MapPoint,
        count: z.number().int().min(1).max(MAX_FISH_PER_SWARM),
      }),
    )
    .max(MAX_FISH_SWARMS),
  /** Editor-only: the cells whose transition overlays the author picked by hand. */
  picks: z.strictObject({ transitions: StoredSet }),
});
export const TerrainDocument = boundedLists(TerrainShape);
export type TerrainDocument = z.infer<typeof TerrainDocument>;
