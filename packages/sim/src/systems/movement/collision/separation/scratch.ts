import { type Fixed, ZERO } from '../../../../core/fixed.js';
import { stepCache } from '../../../../ecs/step-caches.js';
import type { Entity, World } from '../../../../ecs/world.js';
import type { StandingPostGrid } from '../standing-posts.js';
import type { SeparationGates } from './gates.js';
import { SlotGrid } from './slot-grid.js';

/**
 * This tick's colliders by slot, slots ascending by entity id. Columns are overwritten in place and read
 * up to `count` only: an emptied array drops its storage, and regrowing it cost more than the pass.
 */
export interface ColliderColumns {
  count: number;
  readonly entity: Entity[];
  /** Pre-separation Position and its world-axis form (`worldX`, `worldYOf`). */
  readonly x: Fixed[];
  readonly y: Fixed[];
  readonly worldX: Fixed[];
  readonly worldY: Fixed[];
  /** Half-cell node of the pre-separation Position. */
  readonly hx: number[];
  readonly hy: number[];
  readonly grid: SlotGrid;
}

/**
 * Each mover's pre-separation state, so a pair's two halves read the same values whatever the processing
 * order. The heading and goal columns are filled on first ask (`moverHeading`, `moverGoal`), since only a
 * mover in an overlapping pair reads them.
 */
export interface MoverColumns extends ColliderColumns {
  /** A firm collider: an owned fighter. */
  readonly firm: boolean[];
  /** Final route destination and combat status. */
  readonly hasGoal: boolean[];
  readonly goalX: Fixed[];
  readonly goalY: Fixed[];
  readonly engaged: boolean[];
  /** The census whose goal columns the slot holds; any other value means not captured yet. */
  readonly goalCensus: number[];
  readonly headingX: Fixed[];
  readonly headingY: Fixed[];
  /** The census whose heading the slot holds; any other value means not derived yet. */
  readonly headingCensus: number[];
}

/** A point the resolve rewrites in place for each mover. */
export interface ScratchPoint {
  x: Fixed;
  y: Fixed;
}

/** Collections the separation pass refills every tick without reallocating them. */
export interface SeparationScratch {
  readonly movers: MoverColumns;
  /** The posts firm movers resolve against, read only when this census holds a firm mover. */
  posts: StandingPostGrid | undefined;
  /** Made on the first census with a mover and reset every tick after. */
  gates: SeparationGates | undefined;
  census: number;
  /** Per-mover neighbour mover slots and post ids, valid up to the counts the resolve keeps beside them. */
  readonly nearMovers: number[];
  readonly nearPosts: Entity[];
  /** Each collected post's owner and node, beside `nearPosts` until the blocking filter compacts it. */
  readonly nearPostPlayers: number[];
  readonly nearPostNodes: number[];
  readonly push: ScratchPoint;
  readonly candidate: ScratchPoint;
  /** Argument holders for the heading derivation, so it allocates no point. */
  readonly headingFrom: ScratchPoint;
  readonly headingTo: ScratchPoint;
  readonly heading: { hx: Fixed; hy: Fixed };
}

function colliderColumns(): ColliderColumns {
  return { count: 0, entity: [], x: [], y: [], worldX: [], worldY: [], hx: [], hy: [], grid: new SlotGrid() };
}

const scratchByWorld = stepCache<World, SeparationScratch>();

export function separationScratch(world: World): SeparationScratch {
  let scratch = scratchByWorld.get(world);
  if (scratch === undefined) {
    scratch = {
      movers: {
        ...colliderColumns(),
        firm: [],
        hasGoal: [],
        goalX: [],
        goalY: [],
        engaged: [],
        goalCensus: [],
        headingX: [],
        headingY: [],
        headingCensus: [],
      },
      posts: undefined,
      gates: undefined,
      census: 0,
      nearMovers: [],
      nearPosts: [],
      nearPostPlayers: [],
      nearPostNodes: [],
      push: { x: ZERO, y: ZERO },
      candidate: { x: ZERO, y: ZERO },
      headingFrom: { x: ZERO, y: ZERO },
      headingTo: { x: ZERO, y: ZERO },
      heading: { hx: ZERO, hy: ZERO },
    };
    scratchByWorld.set(world, scratch);
  }
  return scratch;
}
