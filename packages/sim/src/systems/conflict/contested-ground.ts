import {
  type BuildingFootprint,
  type ContentSet,
  type FootprintCell,
  footprintCellDx,
  hexDistanceBetween,
} from '@open-northland/data';
import {
  fightsPlayer,
  Health,
  isValidPlayer,
  Owner,
  Position,
  Settler,
  Vehicle,
} from '../../components/index.js';
import type { LookEntry } from '../../core/content-index/looks.js';
import type { Entity, World } from '../../ecs/world.js';
import {
  type HalfCellNode,
  type NodeArea,
  nodeAreaWidth,
  nodeHxOfPosition,
  nodeHyOfPosition,
} from '../../nav/halfcell.js';
import { type PlacementProbe, siteReachFor } from '../footprint/index.js';
import { hexDisc, vehicleDisc } from '../footprint/vehicle-footprint.js';
import { peaceGroundFor } from '../match/peace.js';
import { isFighter } from '../readviews/index.js';
import { type FogState, playerSeesEntity } from '../vision/index.js';
import { SIGHT_RADIUS_NODES } from './targeting.js';
import { standsAtPost } from './tower-post.js';
import { VEHICLE_SCAN_RADIUS_POINTS } from './vehicle-targets.js';
import { vehicleWeapon } from './weapons.js';

/**
 * How near (Manhattan half-cell nodes) a hostile fighter or unarmed vehicle refuses a site: a fighter who
 * can see the ground strikes the foundation the tick it stands. Deliberate divergence: the original places
 * freely under an enemy army (observation). Approximation on three counts: measured at the anchor rather
 * than the walls, with the plain sight radius rather than a bow's reach, and for a holding guard as for an
 * attacker.
 */
export const CONTESTED_GROUND_RADIUS_NODES = SIGHT_RADIUS_NODES;

/** How near (map points) a hostile armed vehicle refuses a site: as far as a siege vehicle out of its hold
 *  stance looks for a target, past its shot's own reach. Measured at the anchor, and for a holding vehicle
 *  as for an attacker, as {@link CONTESTED_GROUND_RADIUS_NODES} is. */
export const CONTESTED_SIEGE_RADIUS_POINTS = VEHICLE_SCAN_RADIUS_POINTS;

export interface ContestedGround {
  readonly contested: (hx: number, hy: number) => boolean;
  /** Names the contesters whose radius reaches into the node box, so a memo over that box knows when one
   *  of them moved. */
  readonly keyWithin: (minHx: number, maxHx: number, minHy: number, maxHy: number) => string;
  /** The nodes the contesters stand on: a fighter's own, and the whole disc of a vehicle. */
  readonly stoodOn: readonly HalfCellNode[];
}

const NO_CONTESTERS: readonly HalfCellNode[] = [];

type CoarseCells = Map<number, Map<number, HalfCellNode[]>>;

/** Contesters of one reach, bucketed in coarse cells `edge` nodes a side: no node `reaches` accepts lies
 *  farther than `edge` from its contester on either axis, so a query reads at most nine cells. */
interface ContesterGrid {
  readonly edge: number;
  readonly reaches: (c: HalfCellNode, hx: number, hy: number) => boolean;
  readonly cells: CoarseCells;
}

function fighterGrid(): ContesterGrid {
  return {
    edge: CONTESTED_GROUND_RADIUS_NODES,
    reaches: (c, hx, hy) => Math.abs(c.hx - hx) + Math.abs(c.hy - hy) <= CONTESTED_GROUND_RADIUS_NODES,
    cells: new Map(),
  };
}

/** A node within `r` map points lies at most `r` rows and `r` half-cell columns off. */
function siegeGrid(): ContesterGrid {
  return {
    edge: CONTESTED_SIEGE_RADIUS_POINTS,
    reaches: (c, hx, hy) => hexDistanceBetween(c.hx, c.hy, hx, hy) <= CONTESTED_SIEGE_RADIUS_POINTS,
    cells: new Map(),
  };
}

interface ContestedMemo {
  readonly version: number;
  readonly fogGeneration: number;
  readonly ground: ContestedGround;
}

/** One scan per world mutation and fog rebuild, shared by the command, the AI search, and every frame the
 *  app probes between ticks. Derived read-state, never hashed. */
const memo = new WeakMap<World, Map<number, ContestedMemo>>();

/**
 * The ground `player` may not build on right now: every node within {@link CONTESTED_GROUND_RADIUS_NODES}
 * of a living fighter or an unarmed vehicle (a cart or ship), or {@link CONTESTED_SIEGE_RADIUS_POINTS} of an
 * armed one (a catapult), the seat can see and whose owner fights it ({@link fightsPlayer}). A vehicle on the
 * map contests crewed or not (project rule). Civilians and animals are no army, and a garrison at its post
 * is a fortification rather than one, so none of them contest.
 */
export function contestedGroundFor(
  world: World,
  content: ContentSet,
  fog: FogState | undefined,
  player: number,
): ContestedGround {
  const version = world.mutationVersion;
  const fogGeneration = fog?.generation ?? -1;
  let perPlayer = memo.get(world);
  if (perPlayer === undefined) {
    perPlayer = new Map();
    memo.set(world, perPlayer);
  }
  const held = perPlayer.get(player);
  if (held !== undefined && held.version === version && held.fogGeneration === fogGeneration) {
    return held.ground;
  }
  const ground = scanContestedGround(world, content, fog, player);
  perPlayer.set(player, { version, fogGeneration, ground });
  return ground;
}

/** Whose placement a probe judges. */
export interface SeatPlacement {
  /** The seat placing; without one only the footprint rule applies. */
  readonly player?: number | undefined;
  /** Off drops the seat's site reach, for a placement through the admin channel. On by default. */
  readonly withinReach?: boolean | undefined;
  /** The look a paper stands. It stands finished at once, so there is no foundation to strike and an army
   *  near it refuses nothing; only one on its plot does ({@link armyUnderPlots}). */
  readonly paperLook?: LookEntry | undefined;
}

/** A look without a footprint covers its anchor alone. */
const ANCHOR_ONLY: readonly FootprintCell[] = [{ dx: 0, dy: 0 }];

/**
 * Over the anchors of `area`, row-major from its minimum corner: 1 where the plot of a house with
 * `footprint`, its reserved zone, would cover a node of `stoodOn`. Project rule, so a paper cannot shove an
 * army apart. Cost: the plot once per node the armies in sight stand on.
 */
export function armyUnderPlots(
  stoodOn: readonly HalfCellNode[],
  footprint: BuildingFootprint | undefined,
  area: NodeArea,
): Uint8Array {
  const width = nodeAreaWidth(area);
  const covered = new Uint8Array(width * (area.maxHy - area.minHy + 1));
  const plot = footprint?.reserved ?? ANCHOR_ONLY;
  for (const node of stoodOn) {
    for (const cell of plot) {
      const hy = node.hy - cell.dy;
      if (hy < area.minHy || hy > area.maxHy) continue;
      const hx = node.hx - footprintCellDx(hy, cell);
      if (hx < area.minHx || hx > area.maxHx) continue;
      covered[(hy - area.minHy) * width + (hx - area.minHx)] = 1;
    }
  }
  return covered;
}

/** A house's `footprint` rule and, for an owned placement, the seat's site reach ({@link siteReachFor}),
 *  the contested-ground rule and the ground a lobby peace keeps the seat off ({@link peaceGroundFor}), as
 *  one probe: the placement command, the computer players' site search and the placement ghost read the
 *  same verdict. */
export function seatPlacementProbe(
  world: World,
  content: ContentSet,
  fog: FogState | undefined,
  footprint: PlacementProbe,
  placement: SeatPlacement,
): PlacementProbe {
  const { player } = placement;
  if (player === undefined) return footprint;
  const ground = contestedGroundFor(world, content, fog, player);
  const { paperLook } = placement;
  const refusedByArmy = (x: number, y: number): boolean =>
    paperLook === undefined
      ? ground.contested(x, y)
      : armyUnderPlots(ground.stoodOn, paperLook.footprint, { minHx: x, minHy: y, maxHx: x, maxHy: y })[0] ===
        1;
  const reach = placement.withinReach !== false ? siteReachFor(world, player) : null;
  const peace = peaceGroundFor(world, player);
  return {
    canPlace: (x, y) =>
      footprint.canPlace(x, y) &&
      (reach?.reaches(x, y) ?? true) &&
      !refusedByArmy(x, y) &&
      !(peace?.bars(x, y) ?? false),
  };
}

function scanContestedGround(
  world: World,
  content: ContentSet,
  fog: FogState | undefined,
  player: number,
): ContestedGround {
  const grids = [fighterGrid(), siegeGrid()] as const;
  const [fighters, siege] = grids;
  const stoodOn: HalfCellNode[] = [];
  if (isValidPlayer(player)) {
    const contests = (e: Entity, grid: ContesterGrid): void => {
      const owner = world.get(e, Owner).player;
      if (owner === player || !fightsPlayer(world, owner, player)) return;
      const health = world.tryGet(e, Health);
      if (health === undefined || health.hitpoints <= 0) return;
      const p = world.tryGet(e, Position);
      if (p === undefined || !playerSeesEntity(world, fog, player, e)) return;
      const node = { hx: nodeHxOfPosition(p.x, p.y), hy: nodeHyOfPosition(p.x, p.y) };
      cellFor(grid.cells, coarseOf(node.hx, grid.edge), coarseOf(node.hy, grid.edge)).push(node);
      const disc = vehicleDisc(world, content, e);
      if (disc === null) stoodOn.push(node);
      else stoodOn.push(...hexDisc(node, disc.radius));
    };
    for (const e of world.query(Settler, Owner)) {
      if (isFighter(world, content, e) && standsAtPost(world, e) === null) {
        contests(e, fighters);
      }
    }
    // A carried vehicle has no Position, so only one standing on the map contests.
    for (const e of world.query(Vehicle, Owner)) {
      contests(e, vehicleWeapon({ content }, world.get(e, Vehicle)) === null ? fighters : siege);
    }
  }
  return {
    contested: (hx, hy) => gridContests(fighters, hx, hy) || gridContests(siege, hx, hy),
    keyWithin: (minHx, maxHx, minHy, maxHy) => {
      const parts: string[] = [];
      for (const [i, { cells, edge }] of grids.entries()) {
        for (let cx = coarseOf(minHx - edge, edge); cx <= coarseOf(maxHx + edge, edge); cx++) {
          for (let cy = coarseOf(minHy - edge, edge); cy <= coarseOf(maxHy + edge, edge); cy++) {
            for (const c of contestersIn(cells, cx, cy)) parts.push(`${i}:${c.hx},${c.hy}`);
          }
        }
      }
      return parts.join(';');
    },
    stoodOn,
  };
}

function gridContests(grid: ContesterGrid, hx: number, hy: number): boolean {
  if (grid.cells.size === 0) return false; // most maps have no hostile vehicle in sight
  const cx = coarseOf(hx, grid.edge);
  const cy = coarseOf(hy, grid.edge);
  for (let dx = -1; dx <= 1; dx++) {
    for (let dy = -1; dy <= 1; dy++) {
      for (const c of contestersIn(grid.cells, cx + dx, cy + dy)) {
        if (grid.reaches(c, hx, hy)) return true;
      }
    }
  }
  return false;
}

function coarseOf(node: number, edge: number): number {
  return Math.floor(node / edge);
}

function contestersIn(cells: CoarseCells, cx: number, cy: number): readonly HalfCellNode[] {
  return cells.get(cx)?.get(cy) ?? NO_CONTESTERS;
}

function cellFor(cells: CoarseCells, cx: number, cy: number): HalfCellNode[] {
  let column = cells.get(cx);
  if (column === undefined) {
    column = new Map();
    cells.set(cx, column);
  }
  let cell = column.get(cy);
  if (cell === undefined) {
    cell = [];
    column.set(cy, cell);
  }
  return cell;
}
