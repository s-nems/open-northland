import { type FootprintCell, footprintCellDx } from '@open-northland/data';
import {
  buildingCostFactor,
  Damaged,
  GateControl,
  Health,
  LandscapeResource,
  Owner,
  ownerOf,
  Palisade,
  PalisadeBlocking,
  Position,
  Stockpile,
  stampOwner,
  UnderConstruction,
} from '../../components/index.js';
import type { Command, PalisadeGroundWaiver } from '../../core/commands/index.js';
import { fx, ONE } from '../../core/fixed.js';
import type { ChangeFeed, Entity, World } from '../../ecs/world.js';
import type { BlockOverlay } from '../../nav/block-overlay.js';
import { type HalfCellNode, hexNeighboursOf, nodeOfPosition, positionOfNode } from '../../nav/halfcell.js';
import { columnStepMiddles } from '../../nav/pathfinding/index.js';
import type { NodeId, ScriptLandscapeType, TerrainGraph } from '../../nav/terrain/index.js';
import type { SystemContext } from '../context.js';
import { evictLooseGoodsFromCells } from '../economy/goods-evict.js';
import { markShortPool } from '../economy/repair.js';
import { evictWorkFlagsFromCells } from '../economy/work-flag.js';
import { translatedCells } from '../footprint/geometry.js';
import { dynamicBlockOverlay } from '../footprint/index.js';
import { clearLineGround, lineGroundOpen } from '../footprint/line-ground.js';
import { placementBlockerGrid } from '../footprint/placement/blocker-grid.js';
import { palisadeBodyCells } from '../footprint/placement/blockers.js';
import { canPlacePalisadeAnchor, type PlacementProbe } from '../footprint/placement/index.js';
import { anyRouteFollowed, invalidateRoutesThrough, retryFailedRoutes } from '../landscape/routes.js';
import { landscapeTypes } from '../landscape/view.js';
import { ruledBuildingPool } from '../match/strength-rules.js';
import { evictSettlersFromCells, settlersByNode } from '../movement/evict.js';
import { isTravelling } from '../movement/nav-state.js';
import { cancelRoadSitesUnder } from '../roads/sites.js';
import { liveColumnStep } from '../spatial/mover-node.js';
import { canonicalById, NodeBuckets } from '../spatial/nodes.js';
import { scaledBill } from '../stores/construction.js';
import { releaseWallBreaches } from './breach.js';
import { mapEdgeWallWalk } from './map-edge.js';
import { joinedPieceAllowance } from './pieces.js';

export type PalisadeGateAxis = 0 | 1 | 2;

export interface PalisadeGateProbeResult {
  readonly canConvert: boolean;
  /** The gate row this result speaks for; null when no offered row suits the hovered node. */
  readonly gfxIndex: number | null;
  readonly center: Entity | null;
  readonly axis: PalisadeGateAxis | null;
  /** The span's two neighbours of the centre, which the gate entity absorbs. */
  readonly remove: readonly Entity[];
  /** All five walls of a convertible span, centre included; empty when the conversion is refused. */
  readonly walls: readonly Entity[];
  /** The five nodes at offsets -2..2 along the gate axis, so the centre is the middle one. */
  readonly span: readonly { hx: number; hy: number }[];
}

export function palisadeType(terrain: TerrainGraph, gfxIndex: number): ScriptLandscapeType | undefined {
  const type = landscapeTypes(terrain).get(gfxIndex);
  return type?.wall === undefined ? undefined : type;
}

/** The body a wall row stamps as placement ground: an open gate keeps its shut row's. */
export function placementWalkOf(terrain: TerrainGraph, type: ScriptLandscapeType): readonly FootprintCell[] {
  const gate = type.wall?.gate;
  if (gate?.open !== true) return type.walk;
  const closed = palisadeType(terrain, gate.counterpartGfxIndex);
  return closed?.wall?.gate?.open === false ? closed.walk : type.walk;
}

/** A reusable placement query shared by the UI ghost and command application: the blocker grid, then the
 *  ground rule a road shares on every body cell. `waivedGround` names stamps the site may stand over; a
 *  piece laid for `owner` stands over the pieces it joins instead. */
export function palisadePlacementProbe(
  world: World,
  content: SystemContext['content'],
  terrain: TerrainGraph,
  gfxIndex: number,
  overUpgradeGround = false,
  waivedGround: readonly PalisadeGroundWaiver[] = [],
  owner?: number,
): PlacementProbe | null {
  const type = palisadeType(terrain, gfxIndex);
  if (type === undefined) return null;
  const body = placementWalkOf(terrain, type);
  const grid = placementBlockerGrid(world, content, terrain);
  const allowances = new Map(waivedGround.map((w) => [w.y * terrain.width + w.x, w]));
  const waived = allowances.size === 0 ? undefined : (slot: number) => allowances.get(slot);
  const joined = joinedPieceAllowance(world, terrain, type, owner);
  return {
    canPlace: (x, y) => {
      // Only a body that lies over a wall has a joined piece to look for.
      const overWall = body.some(
        (c) => (grid.palisadeBody[(y + c.dy) * terrain.width + x + footprintCellDx(y, c)] ?? 0) > 0,
      );
      const meets = overWall ? joined(x, y) : undefined;
      // A slot is allowed what either source allows it: a joined piece's body or the caller's waiver.
      const allowance =
        meets === undefined || waived === undefined
          ? (meets ?? waived)
          : (slot: number) => meets(slot) ?? waived(slot);
      return (
        canPlacePalisadeAnchor(grid, body, x, y, overUpgradeGround, allowance) &&
        body.every((c) => lineGroundOpen(world, content, x + footprintCellDx(y, c), y + c.dy))
      );
    },
  };
}

/** Destroy a wall, gate or wall site with whatever it holds, and let the routes and sieges it stopped go on. */
export function removePalisade(world: World, ctx: SystemContext, e: Entity): void {
  releaseWallBreaches(world, ctx, e);
  world.destroy(e);
  if (ctx.terrain !== undefined) retryFailedRoutes(world, ctx.terrain);
}

/** Remove every wall, gate and wall site whose body covers one of `nodes`, with whatever it holds. */
export function removePalisadesOn(
  world: World,
  ctx: SystemContext,
  terrain: TerrainGraph,
  nodes: ReadonlySet<NodeId>,
): void {
  const { palisadeBody } = placementBlockerGrid(world, ctx.content, terrain);
  const walled = (node: NodeId): boolean =>
    (palisadeBody[terrain.yOf(node) * terrain.width + terrain.xOf(node)] ?? 0) > 0;
  if (![...nodes].some(walled)) return;
  // Only reached when a wall stands there, which a reserve keeps rare.
  const covered = new Set<Entity>();
  for (const e of world.query(Palisade, Position)) {
    palisadeBodyCells(world, e, (x, y) => {
      if (terrain.inBounds(x, y) && nodes.has(terrain.nodeAt(x, y))) covered.add(e);
    });
  }
  for (const e of canonicalById(covered)) removePalisade(world, ctx, e);
}

/** Assemble a wall segment from one validated map-catalog row. Used by the command and authored map boot. */
export function createPalisade(
  world: World,
  type: ScriptLandscapeType,
  spec: {
    readonly x: number;
    readonly y: number;
    readonly tribe: number;
    readonly owner?: number;
    readonly underConstruction: boolean;
    readonly hitpoints?: number;
    readonly placementWalk?: readonly FootprintCell[];
    readonly landscapeId?: number;
  },
): Entity | null {
  const wall = type.wall;
  if (wall === undefined || wall.maxHitpoints <= 0 || wall.repairPerStrike <= 0) return null;
  // An authored pool is sized by the building rule as the record's maximum is.
  const max = ruledBuildingPool(world, wall.maxHitpoints);
  const authored = spec.hitpoints === undefined ? max : ruledBuildingPool(world, spec.hitpoints);
  const hitpoints = spec.underConstruction ? 1 : Math.min(max, Math.max(1, authored));
  const e = world.create();
  world.add(e, Position, positionOfNode(spec.x, spec.y));
  world.add(e, Palisade, {
    gfxIndex: type.typeId,
    tribe: spec.tribe,
    built: spec.underConstruction ? fx.fromInt(0) : ONE,
    walk: type.walk.map((cell) => ({ ...cell })),
    placementWalk: (spec.placementWalk ?? type.walk).map((cell) => ({ ...cell })),
    construction: scaledBill(wall.construction, buildingCostFactor(world)),
    repairPerStrike: wall.repairPerStrike,
    reservation: null,
    gate: wall.gate === undefined ? null : { ...wall.gate },
    ...(wall.joints === undefined ? {} : { piece: true as const }),
  });
  world.add(e, Health, { hitpoints, max });
  world.add(e, Stockpile, { amounts: new Map<number, number>() });
  if (spec.underConstruction) world.add(e, UnderConstruction, { labor: fx.fromInt(0) });
  else world.add(e, PalisadeBlocking, {});
  if (spec.landscapeId !== undefined) world.add(e, LandscapeResource, { id: spec.landscapeId });
  stampOwner(world, e, spec.owner);
  return e;
}

/** Open or close a standing gate, a damaged one included, by swapping to its paired data row, reporting whether the swap landed.
 * Closing is refused while a settler or creature stands on a cell the closed gate would block; a gate
 * already in the requested state counts as landed. */
export function setPalisadeGate(
  world: World,
  ctx: SystemContext,
  command: Extract<Command, { kind: 'setPalisadeGate' }>,
  preserveMode = false,
): boolean {
  const terrain = ctx.terrain;
  const current = world.tryGet(command.palisade, Palisade);
  if (
    terrain === undefined ||
    current === undefined ||
    current.gate === null ||
    !palisadeStands(world, command.palisade)
  )
    return false;
  const recordMode = (): void => {
    if (!preserveMode) world.add(command.palisade, GateControl, { mode: command.open ? 'open' : 'closed' });
  };
  if (current.gate.open === command.open) {
    recordMode();
    return true;
  }
  const target = palisadeType(terrain, current.gate.counterpartGfxIndex);
  if (target?.wall?.gate === undefined || target.wall.gate.open !== command.open) return false;
  if (!command.open && gateClosingOccupied(world, terrain, command.palisade, target.walk)) return false;

  recordMode();
  // Remove + add so footprint journals see the source-record swap as a topology change.
  const blocking = world.has(command.palisade, PalisadeBlocking);
  if (blocking) world.remove(command.palisade, PalisadeBlocking);
  world.remove(command.palisade, Palisade);
  world.add(command.palisade, Palisade, {
    gfxIndex: target.typeId,
    tribe: current.tribe,
    built: current.built,
    walk: target.walk.map((cell) => ({ ...cell })),
    placementWalk: current.placementWalk.map((cell) => ({ ...cell })),
    construction: scaledBill(target.wall.construction, buildingCostFactor(world)),
    repairPerStrike: target.wall.repairPerStrike,
    reservation: current.reservation === null ? null : { ...current.reservation },
    gate: { ...target.wall.gate },
    ...(current.piece === true ? { piece: true as const } : {}),
  });
  const health = world.tryMut(command.palisade, Health);
  const max = ruledBuildingPool(world, target.wall.maxHitpoints);
  if (health !== undefined && health.max !== max) {
    health.hitpoints = Math.min(health.hitpoints, max);
    health.max = max;
  }
  if (blocking) world.add(command.palisade, PalisadeBlocking, {});
  if (blocking && !command.open) settleClosedWall(world, ctx, terrain, command.palisade);
  if (blocking && command.open) retryFailedRoutes(world, terrain);
  return true;
}

/** The cells wall or gate `e` closes with `walk`, at its current footprint. */
function closingCellsOf(
  world: World,
  terrain: TerrainGraph,
  e: Entity,
  walk: readonly FootprintCell[],
): Set<NodeId> {
  const at = world.get(e, Position);
  const { hx, hy } = nodeOfPosition(at.x, at.y);
  return new Set(translatedCells(terrain, walk, hx, hy));
}

/**
 * Settle the ground a wall that just started blocking closed, its body: every walker
 * whose route runs through it stops and searches again, rather than stepping through a gate that shut in
 * front of it, and the settlers standing idle there, the loose goods and the work flags are pushed off,
 * so none is stranded on a node no route leaves. A traveller stays; a wall site waits for it.
 */
export function settleClosedWall(world: World, ctx: SystemContext, terrain: TerrainGraph, e: Entity): void {
  const closing = closingCellsOf(world, terrain, e, world.get(e, Palisade).walk);
  // A map's authored walls stand before anyone walks, so its load skips the route scan.
  if (anyRouteFollowed(world)) invalidateRoutesThrough(world, terrain, closing);
  evictSettlersFromCells(world, ctx, terrain, closing, 'wait');
  evictLooseGoodsFromCells(world, ctx, terrain, closing);
  // Built only when a flag is enclosed: a map's load places every wall before any flag stands.
  let blocked: BlockOverlay | null = null;
  evictWorkFlagsFromCells(world, ctx, terrain, closing, (node) => {
    blocked ??= dynamicBlockOverlay(world, ctx, terrain);
    return !blocked.has(node);
  });
}

/** Whether a traveller stands where wall site `e` would close, or passes between those nodes on a column
 *  step, which the finish waits out. */
export function travellerOnClosing(world: World, terrain: TerrainGraph, e: Entity): boolean {
  const byNode = settlersByNode(world);
  const closing = closingCellsOf(world, terrain, e, world.get(e, Palisade).walk);
  for (const cell of closing) {
    for (const settler of byNode.at(terrain.xOf(cell), terrain.yOf(cell))) {
      if (isTravelling(world, settler)) return true;
    }
  }
  return columnStepperThrough(world, terrain, byNode, closing);
}

/**
 * Whether a settler walks a column step between two nodes one of which is in `cells`. Such a walker reads
 * as standing on the step's start or destination, both row-crossing neighbours of the nodes it passes, so
 * only the settlers on those neighbours are asked.
 */
function columnStepperThrough(
  world: World,
  terrain: TerrainGraph,
  byNode: NodeBuckets,
  cells: ReadonlySet<NodeId>,
): boolean {
  for (const cell of cells) {
    const hy = terrain.yOf(cell);
    for (const near of hexNeighboursOf(terrain.xOf(cell), hy)) {
      if (near.hy === hy) continue;
      for (const settler of byNode.at(near.hx, near.hy)) {
        const step = liveColumnStep(world, settler);
        if (step === undefined) continue;
        for (const middle of columnStepMiddles(terrain, step.from, step.to)) {
          if (middle !== undefined && cells.has(middle)) return true;
        }
      }
    }
  }
  return false;
}

/** The completed gate of `player` standing on `hx,hy` - the anchor itself or any node its closed body
 *  blocks, so a script may name any point along the gate. */
export function playerGateAt(
  world: World,
  terrain: TerrainGraph,
  player: number,
  hx: number,
  hy: number,
): Entity | null {
  const node = terrain.nodeAtClamped(hx, hy);
  for (const e of world.query(Palisade, Position)) {
    const wall = world.get(e, Palisade);
    if (wall.gate === null || !palisadeStands(world, e) || ownerOf(world, e) !== player) continue;
    const at = world.get(e, Position);
    const anchor = nodeOfPosition(at.x, at.y);
    if (terrain.nodeAtClamped(anchor.hx, anchor.hy) === node) return e;
    if (translatedCells(terrain, wall.placementWalk, anchor.hx, anchor.hy).includes(node)) return e;
  }
  return null;
}

/** Whether a settler or creature stands on one of `cells`, or passes between them on a column step. Only movers count: dropped goods and the wall
 *  posts a gate's body overlaps are not something a door can crush. */
function moverOnCells(world: World, terrain: TerrainGraph, cells: ReadonlySet<NodeId>): boolean {
  const byNode = settlersByNode(world);
  for (const cell of cells) {
    if (byNode.at(terrain.xOf(cell), terrain.yOf(cell)).length > 0) return true;
  }
  return columnStepperThrough(world, terrain, byNode, cells);
}

/**
 * Whether a mover stands where the gate's `walk` footprint would close.
 *
 * Approximation: the original swaps the gate record with no occupancy test at all, so it closes on a
 * passer-by. Refusing is this build's adaptation.
 */
function gateClosingOccupied(
  world: World,
  terrain: TerrainGraph,
  gate: Entity,
  walk: readonly FootprintCell[],
): boolean {
  return moverOnCells(world, terrain, closingCellsOf(world, terrain, gate, walk));
}

interface AxialNode {
  readonly q: number;
  readonly r: number;
}

function axialOf(hx: number, hy: number): AxialNode {
  return { q: hx - (hy - (hy & 1)) / 2, r: hy };
}

function offsetOf(q: number, r: number): { hx: number; hy: number } {
  return { hx: q + (r - (r & 1)) / 2, hy: r };
}

function axisNode(center: AxialNode, axis: PalisadeGateAxis, offset: number): { hx: number; hy: number } {
  if (axis === 0) return offsetOf(center.q + offset, center.r);
  if (axis === 1) return offsetOf(center.q, center.r + offset);
  return offsetOf(center.q + offset, center.r - offset);
}

/** Infer the gate's wall axis from its authored closed collision cells. */
function gateAxis(type: ScriptLandscapeType): PalisadeGateAxis | null {
  if (type.wall?.gate?.open !== false || type.walk.length < 2) return null;
  const points = type.walk.map((cell) => axialOf(footprintCellDx(0, cell), cell.dy));
  if (points.every((point) => point.r === points[0]?.r)) return 0;
  if (points.every((point) => point.q === points[0]?.q)) return 1;
  if (points.every((point) => point.q + point.r === (points[0]?.q ?? 0) + (points[0]?.r ?? 0))) return 2;
  return null;
}

/** Canonical order, so two walls forced onto one node pick the same member in a live and a restored world. */
function palisadesByNode(world: World): NodeBuckets {
  return new NodeBuckets(world, canonicalById(world.query(Palisade, Position)));
}

/** The post of a line on a node: neither a gate nor a piece laid on its own, which no gate is cut into. */
function wallAt(byNode: NodeBuckets, world: World, hx: number, hy: number): Entity | null {
  for (const e of byNode.at(hx, hy)) {
    const wall = world.get(e, Palisade);
    if (wall.gate === null && wall.piece !== true) return e;
  }
  return null;
}

function hasStoredGoods(world: World, e: Entity): boolean {
  const stock = world.tryGet(e, Stockpile);
  if (stock === undefined) return false;
  for (const amount of stock.amounts.values()) if (amount > 0) return true;
  return false;
}

/** The health, in percent of its maximum, each wall of a gate's run must hold. Original behavior. */
export const GATE_MIN_HEALTH_PCT = 75;
const PERCENT = 100;

/** The wall run a gate converts, in steps along its axis from the centre. */
export const GATE_SPAN_OFFSETS = [-2, -1, 0, 1, 2] as const;

/**
 * Authoritative five-wall conversion query used by both the UI preview and command application.
 *
 * Original behavior: the hovered point and the four nodes two steps either way along one hex direction
 * must all be the player's own wall record, each at three quarters of its maximum valency or better,
 * and within 8 height units of the centre. The original tries the three gate directions in turn; each
 * authored gate row carries one of them, so the held row picks the axis here instead.
 *
 * Omitted: the original then walks the two lines flanking the run and refuses a blocked one, so it also
 * demands open ground alongside - a gate must lead somewhere. This build tests only the gate's own body
 * for a mover, which admits spans the original would refuse.
 */
export function palisadeGateProbe(
  world: World,
  terrain: TerrainGraph,
  hx: number,
  hy: number,
  gfxIndexes: readonly number[],
  player?: number,
): PalisadeGateProbeResult {
  // The node index is the walk this query pays for, so the offered rows share one build: the caller
  // hands over every authored orientation and the first that suits the hovered run wins.
  const byNode = palisadesByNode(world);
  let fallback: PalisadeGateProbeResult | null = null;
  for (const gfxIndex of gfxIndexes) {
    const result = probeGateRow(world, terrain, byNode, hx, hy, gfxIndex, player);
    if (result.canConvert) return result;
    if (fallback === null || (fallback.span.length === 0 && result.span.length > 0)) fallback = result;
  }
  return fallback ?? NO_GATE_PROBE;
}

/**
 * Every wall of `player` a gate can go into: the convertible probe of each own finished segment as a
 * centre, over the same rows {@link palisadeGateProbe} offers. One node index serves the whole scan. The
 * mover in the opening is left to the live probe, since it changes every tick and costs a settler scan
 * per centre.
 */
export function palisadeGateSites(
  world: World,
  terrain: TerrainGraph,
  gfxIndexes: readonly number[],
  player: number,
): PalisadeGateProbeResult[] {
  const byNode = palisadesByNode(world);
  const sites: PalisadeGateProbeResult[] = [];
  for (const e of canonicalById(world.query(Palisade, Position))) {
    if (ownerOf(world, e) !== player || world.get(e, Palisade).gate !== null) continue;
    if (!palisadeStands(world, e)) continue;
    const p = world.get(e, Position);
    const node = nodeOfPosition(p.x, p.y);
    for (const gfxIndex of gfxIndexes) {
      const result = probeGateRow(world, terrain, byNode, node.hx, node.hy, gfxIndex, player, false);
      if (result.canConvert) {
        sites.push(result);
        break;
      }
    }
  }
  return sites;
}

/** The per-wall inputs of {@link palisadeGateSites} besides the wall set: construction, owner, health and
 *  the stock a gate's cleared neighbours may not hold. */
const GATE_SITE_MEMBERSHIP = [UnderConstruction, Owner, Health, Stockpile];
const GATE_SITE_VALUES = [Owner, Health, Stockpile];

interface GateSiteWatch {
  readonly feed: ChangeFeed;
  /** Bumped by every drained write that lands on a wall. */
  revision: number;
}

const gateSiteWatches = new WeakMap<World, GateSiteWatch>();

/**
 * A token over the inputs of {@link palisadeGateSites} other than movers. The Palisade membership
 * generation carries the wall set and every gate swap; a change feed catches the per-wall inputs, so a
 * settler's heal or a house's stock leaves it alone. Never hashed.
 */
export function palisadeLayoutVersion(world: World): string {
  let watch = gateSiteWatches.get(world);
  if (watch === undefined) {
    watch = { feed: world.watchChanges(GATE_SITE_MEMBERSHIP, GATE_SITE_VALUES), revision: 0 };
    gateSiteWatches.set(world, watch);
  }
  let wallChanged = false;
  const lost = watch.feed.drain((e) => {
    if (!wallChanged && world.has(e, Palisade)) wallChanged = true;
  });
  if (lost || wallChanged) watch.revision++;
  return `${world.componentGeneration(Palisade)}.${watch.revision}`;
}

/** The nodes `player`'s walls, gates and wall sites stand on, which a new wall line may join. */
export function ownPalisadeNodes(world: World, player: number): (hx: number, hy: number) => boolean {
  const byNode = palisadesByNode(world);
  return (hx, hy) => byNode.at(hx, hy).some((e) => ownerOf(world, e) === player);
}

/** The nodes {@link ownPalisadeNodes} accepts, listed. */
export function ownPalisadeNodeList(world: World, player: number): HalfCellNode[] {
  const nodes: HalfCellNode[] = [];
  for (const e of world.query(Palisade, Position)) {
    if (ownerOf(world, e) !== player) continue;
    const p = world.get(e, Position);
    nodes.push(nodeOfPosition(p.x, p.y));
  }
  return nodes;
}

const NO_GATE_PROBE: PalisadeGateProbeResult = {
  canConvert: false,
  gfxIndex: null,
  center: null,
  axis: null,
  remove: [],
  walls: [],
  span: [],
};

function probeGateRow(
  world: World,
  terrain: TerrainGraph,
  byNode: NodeBuckets,
  hx: number,
  hy: number,
  gfxIndex: number,
  player?: number,
  checkMovers = true,
): PalisadeGateProbeResult {
  const type = palisadeType(terrain, gfxIndex);
  const axis = type === undefined ? null : gateAxis(type);
  const empty = { canConvert: false, gfxIndex, center: null, axis, remove: [], walls: [], span: [] } as const;
  if (type?.wall?.gate?.open !== false || axis === null) return empty;
  const center = wallAt(byNode, world, hx, hy);
  const axial = axialOf(hx, hy);
  const span = GATE_SPAN_OFFSETS.map((offset) => axisNode(axial, axis, offset));
  if (center === null) return { ...empty, span };
  const centerWall = world.get(center, Palisade);
  const owner = ownerOf(world, center);
  if (player !== undefined && owner !== player) return { ...empty, center, span };
  const walls: Entity[] = [];
  const centerElevation = terrain.elevationAt(hx, hy);
  for (const node of span) {
    const e = wallAt(byNode, world, node.hx, node.hy);
    if (e === null) return { ...empty, center, span };
    const wall = world.get(e, Palisade);
    const health = world.tryGet(e, Health);
    if (
      !palisadeStands(world, e) ||
      wall.tribe !== centerWall.tribe ||
      ownerOf(world, e) !== owner ||
      health === undefined ||
      health.hitpoints * PERCENT < health.max * GATE_MIN_HEALTH_PCT ||
      Math.abs(terrain.elevationAt(node.hx, node.hy) - centerElevation) > 8
    ) {
      return { ...empty, center, span };
    }
    walls.push(e);
  }
  // The source clears the two neighbours and stamps the gate on the centre; the span's outer posts stay
  // standing inside the gate's own body, which is why collision reads nodes rather than entities.
  const remove = [walls[1], walls[3]].filter((e): e is Entity => e !== undefined);
  if (remove.some((e) => hasStoredGoods(world, e))) return { ...empty, center, span };
  const at = world.get(center, Position);
  const anchor = nodeOfPosition(at.x, at.y);
  if (
    checkMovers &&
    moverOnCells(world, terrain, new Set(translatedCells(terrain, type.walk, anchor.hx, anchor.hy)))
  ) {
    return { ...empty, center, span };
  }
  return { canConvert: true, gfxIndex, center, axis, remove, walls, span };
}

/** Install a completed closed gate on the centre of a qualifying five-wall run, clearing its two
 * neighbours. The outer pair stays, exactly as the original leaves it. */
export function convertPalisadeGate(
  world: World,
  ctx: SystemContext,
  command: Extract<Command, { kind: 'convertPalisadeGate' }>,
): void {
  const terrain = ctx.terrain;
  const p = world.tryGet(command.palisade, Position);
  if (terrain === undefined || p === undefined) return;
  const node = nodeOfPosition(p.x, p.y);
  const probe = palisadeGateProbe(
    world,
    terrain,
    node.hx,
    node.hy,
    [command.gfxIndex],
    ownerOf(world, command.palisade),
  );
  if (!probe.canConvert || probe.center !== command.palisade) return;
  // Every guard runs before the span is torn down, so a rejected conversion never leaves a gap.
  const type = palisadeType(terrain, command.gfxIndex);
  const wall = type?.wall;
  if (type === undefined || wall?.gate?.open !== false) return;
  const centerWall = world.get(command.palisade, Palisade);
  for (const e of probe.remove) world.destroy(e);
  // A damaged centre becomes a whole new gate.
  world.remove(command.palisade, Damaged);
  world.remove(command.palisade, PalisadeBlocking);
  world.remove(command.palisade, Palisade);
  world.add(command.palisade, Palisade, {
    gfxIndex: type.typeId,
    tribe: centerWall.tribe,
    built: fx.fromInt(1),
    walk: type.walk.map((cell) => ({ ...cell })),
    placementWalk: placementWalkOf(terrain, type).map((cell) => ({ ...cell })),
    construction: scaledBill(wall.construction, buildingCostFactor(world)),
    repairPerStrike: wall.repairPerStrike,
    reservation: null,
    gate: { ...wall.gate },
  });
  const max = ruledBuildingPool(world, wall.maxHitpoints);
  world.add(command.palisade, Health, { hitpoints: max, max });
  world.add(command.palisade, PalisadeBlocking, {});
  settleClosedWall(world, ctx, terrain, command.palisade);
}

/** A standing wall or gate, damaged or whole, rather than a segment still to be raised. */
function palisadeStands(world: World, e: Entity): boolean {
  return !world.has(e, UnderConstruction);
}

export function placePalisade(
  world: World,
  ctx: SystemContext,
  command: Extract<Command, { kind: 'placePalisade' }>,
): void {
  const terrain = ctx.terrain;
  if (terrain === undefined) return;
  const type = palisadeType(terrain, command.gfxIndex);
  if (type === undefined) return;
  if (command.force !== true) {
    const probe = palisadePlacementProbe(
      world,
      ctx.content,
      terrain,
      command.gfxIndex,
      command.overUpgradeGround === true,
      command.waivedGround,
      command.owner,
    );
    if (probe === null || !probe.canPlace(command.x, command.y)) return;
  }
  const walk = mapEdgeWallWalk(
    terrain,
    type,
    command.x,
    command.y,
    (x, y) => palisadePlacementProbe(world, ctx.content, terrain, command.gfxIndex)?.canPlace(x, y) === true,
  );
  const entity = createPalisade(world, walk === type.walk ? type : { ...type, walk }, {
    x: command.x,
    y: command.y,
    tribe: command.tribe,
    ...(command.owner !== undefined ? { owner: command.owner } : {}),
    underConstruction: command.underConstruction === true,
    ...(command.hitpoints !== undefined ? { hitpoints: command.hitpoints } : {}),
    ...(command.landscapeId !== undefined ? { landscapeId: command.landscapeId } : {}),
    placementWalk: type.wall?.gate === undefined ? walk : placementWalkOf(terrain, type),
  });
  if (entity === null) return;
  cancelRoadSitesUnder(world, ctx, entity);
  const body: HalfCellNode[] = [];
  palisadeBodyCells(world, entity, (hx, hy) => body.push({ hx, hy }));
  clearLineGround(world, ctx, body);
  if (world.has(entity, PalisadeBlocking)) {
    settleClosedWall(world, ctx, terrain, entity);
    // An authored wall below its maximum starts on the builders' list with no blow behind it; a new
    // segment's pool climbs with its build instead.
    markShortPool(world, ctx, entity);
  }
}
