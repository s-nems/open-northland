import {
  type BuildingFootprint,
  type FootprintCell,
  footprintCellDx,
  footprintCellMaxAbsDx,
} from '@open-northland/data';
import { Building, Resource } from '../../components/index.js';
import type { Entity, World } from '../../ecs/world.js';
import type { HalfCellNode } from '../../nav/halfcell.js';
import type { NodeId, TerrainGraph } from '../../nav/terrain/index.js';
import { seatPlacementProbe } from '../conflict/contested-ground.js';
import type { SystemContext } from '../context.js';
import { ANCHOR_ONLY, houseFootprintOf } from '../footprint/geometry.js';
import { placementBlockerGrid } from '../footprint/placement/blocker-grid.js';
import { placementProbe } from '../footprint/placement/building.js';
import type { HouseKey } from '../readviews/house.js';
import { roadSitesByNode } from '../roads/site-index.js';
import { resourcesAtNode } from '../spatial/resources.js';
import { goodTypeByContentId } from './content-lookup.js';
import type { EnemyFire } from './military/defence/index.js';
import { anchorNodeOf } from './node-geometry.js';

/** How far from a `plantable` entry's anchor free sowable ground may lie when none fits under its
 *  footprint, in lattice Manhattan nodes (authored): a few steps, well inside the field radius the
 *  workers sow within. */
export const GRASS_BESIDE_NODES = 6;

/** The deposits a workshop's gatherers dig, which a seat building never covers (authored): the scarce
 *  ones a covered deposit would lose. The engine's blockers already keep a zone off every walk body, so
 *  this adds only the walk-free deposits. Owner ruling: a seat builds wherever there is room, so clay,
 *  mushrooms, herbs, trunks and carcasses stay coverable. */
const DEPOSIT_GOOD_IDS: readonly string[] = ['stone', 'iron', 'gold'];

/** How far out from its anchor a building of the type's chain ever has a wall, in Manhattan nodes: what an
 *  enemy shot at the building reaches for. */
function wallSpan(footprint: BuildingFootprint | undefined): number {
  let span = 0;
  for (const c of [...(footprint?.familyBody ?? []), ...(footprint?.blocked ?? [])]) {
    span = Math.max(span, footprintCellMaxAbsDx(c) + Math.abs(c.dy));
  }
  return span;
}

/**
 * The seat's placement test for one building type, built once a search: the anchors every building on
 * the map holds, the seat's own placement probe, and the deposit zone. {@link SpotAcceptor.around} narrows
 * it to one search's fan: a node is accepted when the building may anchor there, the anchor is free, and
 * no enemy shooter reaches the site. With `spareGrass` the building's reserved zone must also keep off
 * every grass node (`grassReserved`).
 */
export interface SpotAcceptor {
  around(
    underFire: EnemyFire,
    centre: HalfCellNode,
    fan: number,
    spareGrass?: boolean,
  ): (x: number, y: number) => boolean;
  /** Whether an earlier test of this acceptor already found that the building can never be placed on the
   *  in-bounds node `(x, y)`: one read, for a search to drop the node before its own dearer bounds. */
  refused(x: number, y: number): boolean;
  /** Whether a sowable node no building stands on or reserves lies within {@link GRASS_BESIDE_NODES} of
   *  `(x, y)` on its walk component, where the workers can reach it. */
  grassBeside(x: number, y: number): boolean;
}

/** Bits of a node's remembered answers within one {@link SpotAcceptor}. */
const UNJUDGED = 0;
const PLACE_JUDGED = 1;
/** The building may be placed there: buildable ground free of another anchor, the seat's probe passes and
 *  it covers no kept deposit and no road. */
const PLACEABLE = 2;
const GRASS_JUDGED = 4;
const ON_GRASS = 8;
/** The node, as a cell of some anchor's zone, holds a deposit the seat keeps: one answer for the many
 *  anchors whose zones cover it. */
const DEPOSIT_JUDGED = 16;
const ON_DEPOSIT = 32;
const VERDICT_BITS = 6;
const BITS_PER_BYTE = 8;
const VERDICT_MASK = (1 << VERDICT_BITS) - 1;
/** The last acceptor number a `Uint32` cell holds above its verdict bits. */
const LAST_ACCEPTOR = 2 ** (Uint32Array.BYTES_PER_ELEMENT * BITS_PER_BYTE - VERDICT_BITS) - 1;

/** Per node, the number of the acceptor that last judged it above that acceptor's verdict bits. */
interface VerdictScratch {
  readonly cells: Uint32Array;
  acceptor: number;
}

/** One scratch grid per terrain, shared by every acceptor: an acceptor reads only cells stamped with its
 *  own number, so a search allocates no grid of its own. Derived scratch, never hashed. */
const verdictScratch = new WeakMap<TerrainGraph, VerdictScratch>();

/** The terrain's scratch under a fresh acceptor number. */
function nextVerdicts(terrain: TerrainGraph): VerdictScratch {
  let scratch = verdictScratch.get(terrain);
  if (scratch === undefined || scratch.cells.length !== terrain.width * terrain.height) {
    scratch = { cells: new Uint32Array(terrain.width * terrain.height), acceptor: 0 };
    verdictScratch.set(terrain, scratch);
  }
  if (scratch.acceptor === LAST_ACCEPTOR) {
    scratch.cells.fill(0);
    scratch.acceptor = 0;
  }
  scratch.acceptor++;
  return scratch;
}

/** Whether a live deposit of `goodType` with `remaining` units keeps the seat's buildings off it; by default
 *  every one does. */
export type DepositKept = (goodType: number, remaining: number) => boolean;

const EVERY_DEPOSIT_KEPT: DepositKept = () => true;

/** `withinReach` off judges a spot without the seat's site reach, for ground none of its people stand on
 *  yet: a placement there is refused until they do. */
export function spotAcceptor(
  world: World,
  ctx: SystemContext,
  terrain: TerrainGraph,
  player: number,
  house: HouseKey,
  depositKept: DepositKept = EVERY_DEPOSIT_KEPT,
  withinReach = true,
): SpotAcceptor {
  const footprint = houseFootprintOf(ctx.content, house);
  const span = wallSpan(footprint);
  const occupied = new Set<NodeId>(); // an off-grid anchor can never match a candidate, so it is left out
  for (const e of world.query(Building)) {
    const node = anchorNodeOf(world, e);
    if (node !== null && terrain.inBounds(node.hx, node.hy)) occupied.add(terrain.nodeAt(node.hx, node.hy));
  }
  const ground = placementProbe(world, ctx.content, terrain, house);
  const probe = seatPlacementProbe(world, ctx.content, ctx.fog, ground, { player, withinReach });
  const reserved = footprint?.reserved;
  const zone = reserved !== undefined && reserved.length > 0 ? reserved : ANCHOR_ONLY;
  const deposits = new Set<number>();
  for (const id of DEPOSIT_GOOD_IDS) {
    const good = goodTypeByContentId(ctx.content, id);
    if (good !== undefined) deposits.add(good.typeId);
  }
  const body = footprint?.familyBody.length ? footprint.familyBody : ANCHOR_ONLY;
  const roadSites = roadSitesByNode(world, terrain);
  let zones: Uint16Array | null = null;
  // A failed search walks its fan once per ground rule, land bound and centre; the acceptor lives within
  // one decision, so each node's placement, grass and deposit answers are judged once.
  const { cells, acceptor: stamp } = nextVerdicts(terrain);
  const verdictAt = (slot: number): number => {
    const held = cells[slot] ?? 0;
    return held >>> VERDICT_BITS === stamp ? held & VERDICT_MASK : UNJUDGED;
  };
  const judge = (slot: number, bits: number): void => {
    cells[slot] = stamp * (1 << VERDICT_BITS) + (verdictAt(slot) | bits);
  };
  const keptDepositAt = (cx: number, cy: number): boolean => {
    if (!terrain.inBounds(cx, cy)) return holdsKeptDeposit(world, deposits, depositKept, cx, cy);
    const slot = cy * terrain.width + cx;
    const verdict = verdictAt(slot);
    if ((verdict & DEPOSIT_JUDGED) !== 0) return (verdict & ON_DEPOSIT) !== 0;
    const kept = holdsKeptDeposit(world, deposits, depositKept, cx, cy);
    judge(slot, kept ? DEPOSIT_JUDGED | ON_DEPOSIT : DEPOSIT_JUDGED);
    return kept;
  };
  return {
    refused: (x, y) => (verdictAt(y * terrain.width + x) & (PLACE_JUDGED | PLACEABLE)) === PLACE_JUDGED,
    grassBeside(x, y) {
      if (!terrain.inBounds(x, y)) return false;
      zones ??= placementBlockerGrid(world, ctx.content, terrain).buildingZone;
      const land = terrain.componentOf(terrain.nodeAt(x, y));
      for (let dy = -GRASS_BESIDE_NODES; dy <= GRASS_BESIDE_NODES; dy++) {
        const span = GRASS_BESIDE_NODES - Math.abs(dy);
        for (let dx = -span; dx <= span; dx++) {
          const cx = x + dx;
          const cy = y + dy;
          if (!terrain.inBounds(cx, cy)) continue;
          const node = terrain.nodeAt(cx, cy);
          if (!terrain.isPlantable(node) || !terrain.isWalkable(node) || occupied.has(node)) continue;
          if ((zones[cy * terrain.width + cx] ?? 0) === 0 && terrain.componentOf(node) === land) return true;
        }
      }
      return false;
    },
    around(underFire, centre, fan, spareGrass = false) {
      const fire = underFire.around(centre.hx, centre.hy, fan, span);
      return (x, y) => {
        if (!terrain.inBounds(x, y)) return false;
        const slot = y * terrain.width + x;
        let verdict = verdictAt(slot);
        if ((verdict & PLACE_JUDGED) === 0) {
          const node = terrain.nodeAt(x, y);
          const placeable =
            terrain.isBuildable(node) &&
            !occupied.has(node) &&
            probe.canPlace(x, y) &&
            !coversKeptDeposit(deposits, zone, x, y, keptDepositAt) &&
            !coversRoad(terrain, roadSites, body, x, y);
          verdict |= placeable ? PLACE_JUDGED | PLACEABLE : PLACE_JUDGED;
          judge(slot, verdict);
        }
        if ((verdict & PLACEABLE) === 0 || fire.reaches(x, y, span)) return false;
        if (!spareGrass) return true;
        if ((verdict & GRASS_JUDGED) === 0) {
          verdict |= coversGrass(terrain, zone, x, y) ? GRASS_JUDGED | ON_GRASS : GRASS_JUDGED;
          judge(slot, verdict);
        }
        return (verdict & ON_GRASS) === 0;
      };
    },
  };
}

/** Whether the body `cells` anchored at `(x, y)` covers a road or a road site. A seat building never does
 *  (authored): a laid road would break under its walls and a site under them is withdrawn. */
function coversRoad(
  terrain: TerrainGraph,
  roadSites: ReadonlyMap<NodeId, Entity>,
  cells: readonly { dx: number; dy: number }[],
  x: number,
  y: number,
): boolean {
  for (let i = 0; i < cells.length; i++) {
    const c = cells[i];
    if (c === undefined) continue;
    const cx = x + footprintCellDx(y, c);
    const cy = y + c.dy;
    if (!terrain.inBounds(cx, cy)) continue;
    const node = terrain.nodeAt(cx, cy);
    if (terrain.isRoad(node) || roadSites.has(node)) return true;
  }
  return false;
}

/** Whether the zone `cells` anchored at `(x, y)` covers a node `keptAt` finds a kept deposit on. */
function coversKeptDeposit(
  deposits: ReadonlySet<number>,
  cells: readonly { dx: number; dy: number }[],
  x: number,
  y: number,
  keptAt: (cx: number, cy: number) => boolean,
): boolean {
  if (deposits.size === 0) return false;
  for (const c of cells) if (keptAt(x + footprintCellDx(y, c), y + c.dy)) return true;
  return false;
}

/** Whether the node `(cx, cy)` holds a `deposits` resource with goods left that `kept` keeps. */
function holdsKeptDeposit(
  world: World,
  deposits: ReadonlySet<number>,
  kept: DepositKept,
  cx: number,
  cy: number,
): boolean {
  for (const e of resourcesAtNode(world, cx, cy)) {
    const r = world.get(e, Resource);
    if (r.remaining > 0 && deposits.has(r.goodType) && kept(r.goodType, r.remaining)) return true;
  }
  return false;
}

/** Whether the zone `cells` anchored at `(x, y)` covers a grass node. */
function coversGrass(terrain: TerrainGraph, cells: readonly FootprintCell[], x: number, y: number): boolean {
  for (const c of cells) {
    const cx = x + footprintCellDx(y, c);
    const cy = y + c.dy;
    if (terrain.inBounds(cx, cy) && terrain.isPlantable(terrain.nodeAt(cx, cy))) return true;
  }
  return false;
}
