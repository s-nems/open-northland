import { defineComponent, type Entity } from '../../ecs/world.js';
import type { NodeId } from '../../nav/terrain/index.js';

/**
 * A harvestable resource node (a tree, ore vein, berry bush) yielding its `goodType` to `harvestAtomic`
 * (the good's `atomicForHarvesting`). `remaining` is the units left, and the `remaining <= 0` gate skips an
 * emptied node. The node occupies the nav node under its `Position`.
 */
export const Resource = defineComponent<{
  goodType: number;
  remaining: number;
  harvestAtomic: number;
  /** Opaque render-variant tag a decoded-map spawn carries (the app's species record index). Never read by
   *  a sim decision, absent on admin/scene spawns. */
  gfxIndex?: number | undefined;
  /** Strokes landed toward the next freed unit of a stroke-counted bare node or a ripe field. Absent until
   *  the first stroke and cleared when a unit frees. */
  strikes?: number | undefined;
}>('Resource', 'economy');

/**
 * One persistent fish-manager swarm. Empty swarms remain so depletion is stable; only a positive swarm
 * reproduces. `continent` is the water under the swarm, read from the map when it is placed, and `shore`
 * the nearest walkable stand resolved then.
 */
export const FishSwarm = defineComponent<{
  count: number;
  readonly continent: number;
  readonly shore: NodeId | null;
}>('FishSwarm', 'economy');

/**
 * The still-buried yields of a multi-good {@link Resource} node, in extraction order: when the current good
 * drains, the node is re-armed as the head layer instead of removed. Built interleaved for a carcass, whose
 * two stages alternate per pluck (`landscapetypes.ini` 79 `cadaver_leather` / 80 `cadaver_meat`). Original
 * behavior: a fresh kill opens on `cadaver_leather`.
 */
export interface ResourceLayer {
  goodType: number;
  amount: number;
  harvestAtomic: number;
  gfxIndex?: number;
}

export const ResourceLayers = defineComponent<{ layers: ResourceLayer[] }>('ResourceLayers', 'economy');

/** One integer cell offset relative to a placed resource node's anchor tile. */
export interface ResourceFootprintCell {
  readonly dx: number;
  readonly dy: number;
}

/**
 * The collision/work cells of a standing {@link Resource} node, from its harvest-stage `[GfxLandscape]`
 * record (`LogicWalkBlockArea`, `LogicBuildBlockArea`, `LogicWorkArea`). `walk` cells enter the dynamic
 * pathfinding overlay, `build` cells reserve the no-building ring, and `work` cells are where a collector
 * stands. A node that blocks nothing says so with empty `walk`/`build`.
 */
export interface ResourceFootprintCells {
  readonly walk: readonly ResourceFootprintCell[];
  readonly build: readonly ResourceFootprintCell[];
  readonly work: readonly ResourceFootprintCell[];
  /** Source `[GfxLandscape].index`, absent on a footprint the sim declares itself rather than reading from
   *  a landscape record. The road and wall ground rule reads its full-grown walk block from it, so a
   *  footprint without one counts as walk-through ground those clear. */
  readonly sourceGfxIndex?: number;
}

/** A footprint read from the content's `[GfxLandscape]` record `gfx`. */
export interface ResourceFootprintRecordKey {
  readonly gfx: number;
  /** The valency its block rows stamp up to; absent, the full-grown object's cells. */
  readonly level?: number;
  /** Drops the build area, for a body lying on walkable ground. */
  readonly buildFree?: true;
}

/** The sim's own stand-in shapes for a node no record describes. */
export type ResourceFootprintStandIn = 'anchor' | 'chest';

/**
 * Every Resource node carries one. A key, not its cells: tens of thousands of nodes share a few hundred
 * shapes, which `resourceFootprintCells` resolves through a per-content memo. Literal cells are for a
 * footprint neither a record nor a stand-in describes.
 */
export type ResourceFootprintData =
  | ResourceFootprintRecordKey
  | { readonly standIn: ResourceFootprintStandIn }
  | ResourceFootprintCells;

export const ResourceFootprint = defineComponent<ResourceFootprintData>('ResourceFootprint', 'economy');

/**
 * Marks a {@link Resource} node that is felled rather than gathered unit-by-unit, faithful to the original's
 * `tree -> "tree falling" -> trunk` lifecycle (`landscapetypes.ini`). `chops` counts the strokes landed so
 * far, each yielding nothing; the stroke that completes the feller's per-unit count drops the whole
 * `Resource.remaining` at its cell as a {@link GroundDrop} trunk pile.
 */
export const Felling = defineComponent<{ chops: number }>('Felling', 'economy');

/**
 * A {@link Felling} node still growing: its valency `level` climbs one growth step at a time up to
 * `levels`, and the component leaves the node once it is full-grown. Below the fellable level the node
 * holds no wood (`Resource.remaining` 0), so every harvest scan passes it by as it does a growing field.
 * `wood` is the yield it holds full-grown.
 */
export const TreeGrowth = defineComponent<{ level: number; levels: number; wood: number }>(
  'TreeGrowth',
  'economy',
);

/**
 * A felled tree's or a picked mushroom's pending regrowth, on an entity of its own: at `dueAtTick` a node
 * of the removed record `gfxIndex` may sprout near half-cell node `(hx, hy)`, taking over the removed
 * node's `goodType` and `harvestAtomic`. A tree's sapling also takes over its full-grown `wood`.
 */
export type RegrowthData = {
  dueAtTick: number;
  hx: number;
  hy: number;
  goodType: number;
  harvestAtomic: number;
  gfxIndex?: number | undefined;
} & Regrown;

/** What a regrowth sprouts: a tree's sapling, holding its full-grown `wood` once fellable, or a mushroom. */
export type Regrown = { kind: 'tree'; wood: number } | { kind: 'mushroom' };

export const Regrowth = defineComponent<RegrowthData>('Regrowth', 'economy', { simOnly: true });

/**
 * Marks a {@link Resource} node that is mined one unit at a time, faithful to the original's
 * `mine -> ore -> pile` pipeline (a mined good has a distinct `landscapeToPickup` "ore" stage, unlike a
 * mushroom whose harvest is its pickup). Each chipped unit drains one off `Resource.remaining` and drops at
 * the node's cell as a {@link GroundDrop} ore pile; the node is removed when `remaining` hits 0.
 */
export const MineDeposit = defineComponent<{
  /** The deposit's full size - the denominator for the render's shrink-by-level pick. Stays the full size
   *  for a node placed already part-mined, so both spawn paths share one ladder. */
  initial: number;
  /** The visual state count this node shrinks through: the `[GfxLandscape]` record's own for a map
   *  placement, the good's uniform fallback otherwise. */
  levels: number;
  /** Strokes landed toward the next unit, reset on each chipped unit; the miner's per-unit count decides
   *  when one frees. */
  strikes: number;
  /** When true, mining chips ore without draining `Resource.remaining` or removing the node. */
  infinite?: true | undefined;
}>('MineDeposit', 'economy');

/**
 * A stump/debris decor entity left where a {@link Felling} node fell (`ls_trees_dead.bmd` "tree debris",
 * `landscapetype` logic 1: pure decor, non-blocking, not harvestable). Like any landscape it keeps a
 * sapling off its own node; `goodType` records which resource it is the remains of.
 */
export const Stump = defineComponent<{ goodType: number }>('Stump', 'economy');

/**
 * Marks a bare `Stockpile` that is a dropped resource pile, riding on the plain `Stockpile + Position`
 * shape the ground-pile machinery already handles. The marker is what a felling collector's collect-trunk
 * drive scans for, and what keeps the pile out of the yard-heap set, so it is neither a delivery sink nor a
 * heap another drop stacks onto. `goodType` is for legibility; its presence is what the sim keys on.
 */
export const GroundDrop = defineComponent<{ goodType: number }>('GroundDrop', 'economy');

/**
 * Names the settler whose harvest made this {@link GroundDrop}, stamped only for a flag-bound gatherer (one
 * carrying a `WorkFlag`). Its collect drive reclaims a drop only when `by` is its own entity. Entity ids are
 * never reused, so a dead owner's id cannot re-alias a live settler.
 */
export const HarvestedBy = defineComponent<{ by: Entity }>('HarvestedBy', 'economy', { simOnly: true });

/** Names the hunter whose shot left this carcass {@link Resource}; absent on a node not shot into being. */
export const KilledBy = defineComponent<{ by: Entity }>('KilledBy', 'economy');

/** Marks a dying animal whose hunter's shot already left its carcass, so its death lays no meat pile. Added
 *  on the lethal hit and gone with the animal in the same tick's cleanup. */
export const LeftCarcass = defineComponent<Record<string, never>>('LeftCarcass', 'economy');

/**
 * A wild berry bush a hungry settler forages directly (the `forage` atomic), no job or tool needed, and
 * which regrows over time. Deliberately not a {@link Resource}: it carries no harvest atomic and never
 * enters a gatherer's harvest scans. Only a `ripe` bush is forageable.
 *
 * Source basis: the `landscapetypes.ini` bush cycle - `bush with fruits` (11) on the PICK trigger
 * (`transition 3 <bush naked> 2 0 18`) yields good 18 `fruit` and becomes `bush naked` (9), which regrows
 * `naked -> flowering (10) -> with fruits (11)` on the periodic GROWTH trigger (`transition 7 ...`). The
 * single `transition 3` means a bush holds exactly one serving. Named divergence: good 18 has no extracted
 * `gatheringPipeline`, so the pick feeds the eater directly instead of producing a good.
 */
export type BerryBushStage = 'bare' | 'flowering' | 'ripe';
export const BerryBush = defineComponent<{
  stage: BerryBushStage;
  /** Opaque render-variant tag. */
  gfxIndex?: number;
}>('BerryBush', 'economy');
