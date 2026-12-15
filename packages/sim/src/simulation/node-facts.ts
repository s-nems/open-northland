/**
 * What every node of the map allows and what takes it, as plain data for a view that draws a world it
 * never steps. Each fact is read from the rule the simulation itself decides by: walking from the
 * walk-block overlay settlers route under, building from the placement count grid the `placeBuilding`
 * command gates on.
 */
import { type ContentSet, type FootprintCell, footprintCellDx } from '@open-northland/data';
import {
  Building,
  landscapeEditState,
  Palisade,
  Position,
  ResourceFootprint,
  Settler,
  Signpost,
  Vehicle,
} from '../components/index.js';
import type { Entity, World } from '../ecs/world.js';
import { nodeHxOfPosition, nodeHyOfPosition } from '../nav/halfcell.js';
import { TERRAIN_FLAG, type TerrainGraph } from '../nav/terrain/index.js';
import { placementBlockerGrid } from '../systems/footprint/placement/blocker-grid.js';
import {
  type BlockerVisit,
  BUILDING_ZONE,
  buildingBlockerCells,
  MOVABLE_BODY,
  OBSTACLE,
  palisadeBodyCells,
  resourceBlockerFootprint,
  signpostBlockerCells,
  vehicleBlockerCells,
} from '../systems/footprint/placement/blockers.js';
import { bodyCellOpen, reservedSlotClear } from '../systems/footprint/placement/building.js';
import { walkBlockMask } from '../systems/footprint/walk-block-mask.js';
import { authoredLandscapes, eachLandscapeBlockCell } from '../systems/landscape/view.js';
import { syncRoadLane } from '../systems/roads/index.js';
import { NODE_SET_STRIDE, type NodeSetAnswer } from './probe-answers.js';

/** The bits of {@link NodeFactsAnswer.facts}. */
export const NODE_FACT = {
  /** A settler may stand on the node: walkable ground no object's walk body blocks. */
  walk: 1,
  /** Some building's walls may stand on the node, as one node of its footprint. */
  build: 2,
  /** Open water, where ships sail. */
  water: 4,
  road: 8,
  /** An object's walk body blocks the node. */
  blocked: 16,
  /** An object keeps the node free without blocking walking: a building's reserved ring and the ground
   *  its upgrades grow over, the build margin of a resource or a landscape object. */
  kept: 32,
  /** A unit, a vehicle's disc or a signpost stands on the node. */
  held: 64,
  /** Some building's reserved zone may cover the node, as one node of its margin round the walls. */
  zone: 128,
} as const;

/** The bits of {@link NodeFactsAnswer.ground}: what a node's ground allows, whatever stands on it. */
export const GROUND_FACT = {
  /** A settler may stand on the ground. */
  walk: 1,
  /** A building's reserved zone may cover the ground. */
  build: 2,
  /** Crops grow there, and a well or a hive may stand on it. */
  plant: 4,
} as const;

/** The bits of a node an object takes. */
const TAKEN = NODE_FACT.blocked | NODE_FACT.kept | NODE_FACT.held;

/** The terrain flag bits the ground facts read, and the {@link GROUND_FACT} bits of each of their
 *  combinations. */
const TERRAIN_FLAGS = TERRAIN_FLAG.walkable | TERRAIN_FLAG.buildable | TERRAIN_FLAG.plantable;
const GROUND_OF_FLAGS = Uint8Array.from(
  { length: TERRAIN_FLAGS + 1 },
  (_, flags) =>
    ((flags & TERRAIN_FLAG.walkable) !== 0 ? GROUND_FACT.walk : 0) |
    ((flags & TERRAIN_FLAG.buildable) !== 0 ? GROUND_FACT.build : 0) |
    ((flags & TERRAIN_FLAG.plantable) !== 0 ? GROUND_FACT.plant : 0),
);

/** A taker entry that names nothing: of an entity where a landscape placement takes the node, of a
 *  placement where an entity does. */
export const NO_TAKER = -1;

export interface NodeFactsAnswer {
  /** The half-cell lattice. */
  readonly width: number;
  readonly height: number;
  /** {@link NODE_FACT} bits per node, row-major. */
  readonly facts: Uint8Array;
  /** {@link GROUND_FACT} bits per node, row-major: the ground under what the facts say takes it. */
  readonly ground: Uint8Array;
  /** The nodes an object blocks, keeps or holds, packed ascending as a {@link NodeSetAnswer}. */
  readonly taken: NodeSetAnswer;
  /** The entity that takes each node of {@link taken}, in its order, else {@link NO_TAKER}. */
  readonly takerEntities: Int32Array;
  /** The type of the landscape placement that takes each node of {@link taken}, else {@link NO_TAKER}:
   *  a node a walk block nothing else names may have neither. */
  readonly takerLandscapes: Int32Array;
}

/** How strongly a thing claims a node: a body over the ground a thing keeps free round it, both over a
 *  signpost, all over a mover standing there. A claim of {@link KEPT} or more that blocks no walking
 *  keeps the node. */
const BODY = 4;
const KEPT = 3;
const POST = 2;
const MOVER = 1;
const UNCLAIMED = 0;

/** The facts of every node: one pass over the map and one over each kind of thing that takes ground,
 *  for a world built once and never stepped. A node two things claim names the stronger claim, the
 *  first claimant on a tie. */
export function nodeFactsAnswer(world: World, content: ContentSet, terrain: TerrainGraph): NodeFactsAnswer {
  const { width, height, nodeCount } = terrain;
  const { claim, entities, landscapes } = landscapeClaims(world, terrain);
  /** The entity the visitors below claim for: one visitor per kind rather than one per entity. */
  let taker = NO_TAKER;
  const take = (hx: number, hy: number, strength: number) => {
    if (hx < 0 || hy < 0 || hx >= width || hy >= height) return;
    const node = hy * width + hx;
    if ((claim[node] ?? UNCLAIMED) >= strength) return;
    claim[node] = strength;
    entities[node] = taker;
    landscapes[node] = NO_TAKER;
  };
  const buildingCell: BlockerVisit = (hx, hy, channel) => {
    if (channel === OBSTACLE) take(hx, hy, BODY);
    else if (channel === BUILDING_ZONE) take(hx, hy, KEPT);
  };
  const bodyCell = (hx: number, hy: number) => take(hx, hy, BODY);
  /** The movable part of what a signpost or a vehicle blocks: the nodes it stands on. */
  const postCell: BlockerVisit = (hx, hy, channel) => {
    if (channel === MOVABLE_BODY) take(hx, hy, POST);
  };
  const moverCell: BlockerVisit = (hx, hy, channel) => {
    if (channel === MOVABLE_BODY) take(hx, hy, MOVER);
  };

  /** Each of `takers` in ascending id, indexed: an answer made once walks them before it is optimized. */
  const claimFor = (takers: readonly Entity[], stake: (e: Entity) => void) => {
    for (let at = 0; at < takers.length; at++) {
      const e = takers[at] as Entity;
      taker = e;
      stake(e);
    }
  };
  // Read off each footprint, not through a visitor: a map's resources are most of its takers.
  const resources = world.canonicalQuery(ResourceFootprint, Position);
  for (let at = 0; at < resources.length; at++) {
    const e = resources[at] as Entity;
    const footprint = resourceBlockerFootprint(world, e);
    if (footprint === null) continue;
    taker = e;
    const { hx, hy, walk, build } = footprint;
    for (let i = 0; i < walk.length; i++) {
      const c = walk[i] as FootprintCell;
      take(hx + footprintCellDx(hy, c), hy + c.dy, BODY);
    }
    for (let i = 0; i < build.length; i++) {
      const c = build[i] as FootprintCell;
      take(hx + footprintCellDx(hy, c), hy + c.dy, KEPT);
    }
  }
  claimFor(world.canonicalQuery(Building, Position), (e) =>
    buildingBlockerCells(world, content, e, buildingCell),
  );
  claimFor(world.canonicalQuery(Palisade, Position), (e) => palisadeBodyCells(world, e, bodyCell));
  claimFor(world.canonicalQuery(Signpost, Position), (e) => signpostBlockerCells(world, e, postCell));
  claimFor(world.canonicalQuery(Vehicle, Position), (e) => vehicleBlockerCells(world, content, e, moverCell));
  claimFor(world.canonicalQuery(Settler, Position), (e) => {
    const p = world.get(e, Position);
    take(nodeHxOfPosition(p.x, p.y), nodeHyOfPosition(p.x, p.y), MOVER);
  });

  syncRoadLane(world, terrain);
  const blocked = walkBlockMask(world, { content }, terrain).levelled().blocked;
  const grid = placementBlockerGrid(world, content, terrain);
  const flags = terrain.flagLane();
  const water = terrain.waterNodeLane();
  const roads = terrain.roadLane();
  const facts = new Uint8Array(nodeCount);
  const ground = new Uint8Array(nodeCount);
  let takenCount = 0;
  for (let node = 0; node < nodeCount; node++) {
    const nodeFlags = flags[node] ?? 0;
    const walkBlocked = (blocked[node] ?? 0) !== 0;
    let bits = 0;
    if ((nodeFlags & TERRAIN_FLAG.walkable) !== 0 && !walkBlocked) bits |= NODE_FACT.walk;
    // Walls need what a margin needs and a clear body besides.
    if ((nodeFlags & TERRAIN_FLAG.buildable) !== 0 && reservedSlotClear(grid, node)) {
      bits |= NODE_FACT.zone;
      if (bodyCellOpen(grid, node)) bits |= NODE_FACT.build;
    }
    if ((water[node] ?? 0) !== 0) bits |= NODE_FACT.water;
    if ((roads[node] ?? 0) !== 0) bits |= NODE_FACT.road;
    const claimed = claim[node] ?? UNCLAIMED;
    if (walkBlocked) bits |= NODE_FACT.blocked;
    else if (claimed >= KEPT) bits |= NODE_FACT.kept;
    else if (claimed !== UNCLAIMED) bits |= NODE_FACT.held;
    facts[node] = bits;
    if ((bits & TAKEN) !== 0) takenCount++;
    ground[node] = GROUND_OF_FLAGS[nodeFlags & TERRAIN_FLAGS] ?? 0;
  }

  const taken = new Uint32Array(takenCount);
  const takerEntities = new Int32Array(takenCount).fill(NO_TAKER);
  const takerLandscapes = new Int32Array(takenCount).fill(NO_TAKER);
  let at = 0;
  for (let y = 0, node = 0; y < height; y++) {
    for (let x = 0; x < width; x++, node++) {
      if (((facts[node] ?? 0) & TAKEN) === 0) continue;
      taken[at] = y * NODE_SET_STRIDE + x;
      if ((claim[node] ?? UNCLAIMED) !== UNCLAIMED) {
        takerEntities[at] = entities[node] ?? NO_TAKER;
        takerLandscapes[at] = landscapes[node] ?? NO_TAKER;
      }
      at++;
    }
  }
  return { width, height, facts, ground, taken, takerEntities, takerLandscapes };
}

/** Each node's claim, its entity taker and its landscape taker. */
interface Claims {
  readonly claim: Uint8Array;
  readonly entities: Int32Array;
  readonly landscapes: Int32Array;
}

/** The claims of the map's own landscape placements, by the index they stand in, while no script or
 *  resource has edited them. */
const authoredClaims = new WeakMap<ReturnType<typeof authoredLandscapes>, Claims>();

/** The claims one answer writes, kept for the next answer on a map of as many nodes until
 *  {@link releaseNodeFactsScratch}: an answer reads them only while it is made, and every answer starts
 *  them from the landscape's own. */
let scratch: Claims | null = null;

/** Lets go of the claims the answers share, for a caller that asks no answer for a while; the next
 *  answer makes them again. */
export function releaseNodeFactsScratch(): void {
  scratch = null;
}

/** The claims the standing landscape placements make, in the answer's scratch: a walk body over the
 *  ground a placement keeps free, the first on a tie. The blocker channels are the ones the placement grid
 *  counts, so a claim names what that grid holds there. */
function landscapeClaims(world: World, terrain: TerrainGraph): Claims {
  const state = landscapeEditState(world);
  const unedited = state.removed.length === 0 && state.added.length === 0;
  const index = authoredLandscapes(terrain);
  const held = unedited ? authoredClaims.get(index) : undefined;
  if (held !== undefined) return copiedInto(scratchOf(terrain.nodeCount), held);
  const { nodeCount } = terrain;
  const claims: Claims = {
    claim: new Uint8Array(nodeCount),
    entities: new Int32Array(nodeCount),
    landscapes: new Int32Array(nodeCount),
  };
  eachLandscapeBlockCell(world, terrain, (node, channel, typeId) => {
    const strength = channel === 'walk' ? BODY : KEPT;
    if ((claims.claim[node] ?? UNCLAIMED) >= strength) return;
    claims.claim[node] = strength;
    claims.entities[node] = NO_TAKER;
    claims.landscapes[node] = typeId;
  });
  if (!unedited) return claims;
  authoredClaims.set(index, claims);
  return copiedInto(scratchOf(nodeCount), claims);
}

function scratchOf(nodeCount: number): Claims {
  if (scratch?.claim.length !== nodeCount) {
    scratch = {
      claim: new Uint8Array(nodeCount),
      entities: new Int32Array(nodeCount),
      landscapes: new Int32Array(nodeCount),
    };
  }
  return scratch;
}

function copiedInto(into: Claims, claims: Claims): Claims {
  into.claim.set(claims.claim);
  into.entities.set(claims.entities);
  into.landscapes.set(claims.landscapes);
  return into;
}
