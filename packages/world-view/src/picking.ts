import {
  badgeAnchor,
  type Camera,
  type DoorBadge,
  type DrawItem,
  type ElevationField,
  type EntityBounds,
  hitsGarrisonFlag,
  screenToHalfCell,
  signRowAt,
} from '@open-northland/render';
import { clientToScreen } from './camera/screen-scale.js';

/**
 * Pure picking math: the screen to world to half-cell-node inverse of the render projection, plus the
 * point and box hit tests over on-screen targets. World px are pre-camera, the space a `DrawItem.x/y`
 * lives in; nodes are the sim's `2W x 2H` lattice.
 */

/** A pickable on-screen target: an entity id + its world-space feet anchor (a `DrawItem.x/y`). */
export interface Pickable {
  readonly ref: number;
  readonly x: number;
  readonly y: number;
  /** The drawable kind, so a click hit-box can be sized per kind when exact bounds aren't available. */
  readonly kind?:
    | 'settler'
    | 'building'
    | 'palisade'
    | 'roadsite'
    | 'vehicle'
    | 'resource'
    | 'signpost'
    | 'chest'
    | 'pile';
  /** A resource or ground-pile target's good. Kept on the hit target so an order uses the exact object
   *  the player clicked instead of looking it up again in a potentially newer simulation snapshot. */
  readonly goodType?: number;
  /** Exact rendered sprite bounds in world px; absent off-screen or without a renderer, which falls back
   *  to the kind box. */
  readonly box?: EntityBounds | undefined;
  /**
   * Solid-texel refinement of a box hit; `undefined` means no exact answer, so the box verdict stands.
   * Wired for buildings, whose box swallows transparent corners, and for resources, so a click beside
   * one is ground; settlers keep the generous box.
   */
  readonly pixelHit?: ((wx: number, wy: number) => boolean | undefined) | undefined;
  /** A house the see-through view fades: a press goes through it to what stands behind. */
  readonly faded?: boolean;
}

/**
 * Whether a drawn item is something the cursor can be over: a fog ghost is a remembered static rather
 * than the live entity, a portrait-only item was force-drawn through the frame's culls, and a worker
 * drawn at its craft is scenery inside its workshop - it stands over the house's own anchor, so
 * targeting it would take every click and marquee meant for the workshop. One performing outside the
 * house, as at the well's crank, stays a unit like any other.
 */
export function isHitTarget(item: DrawItem): boolean {
  const indoors = item.inHouse === true && item.outdoors !== true;
  return item.ghost !== true && item.portraitOnly !== true && !indoors;
}

/** A half-cell node coordinate (integer col,row on the `2W×2H` lattice), the target of a move order. */
export interface Tile {
  readonly col: number;
  readonly row: number;
}

/** Invert the camera: a screen-px point to the world-px point under it. */
export function screenToWorld(camera: Camera, sx: number, sy: number): { x: number; y: number } {
  const scale = camera.scale ?? 1;
  return { x: (sx - camera.offsetX) / scale, y: (sy - camera.offsetY) / scale };
}

/** The camera's forward map: a world-px point to the screen px it is drawn at. */
export function worldToScreen(camera: Camera, wx: number, wy: number): { x: number; y: number } {
  const scale = camera.scale ?? 1;
  return { x: wx * scale + camera.offsetX, y: wy * scale + camera.offsetY };
}

/** Correction passes the elevation-aware inverse takes before giving up; it also stops once the estimate settles. */
const PICK_ELEVATION_PASSES = 8;

/**
 * Invert the projection to the tile drawn under a world-px point. Ground for cell `(col,row)` is drawn at
 * `y = projected_y - liftAt(col,row)`, and the lift cannot be known before the cell, so the flat inverse
 * is iterated to a fixed point.
 */
export function worldToTile(wx: number, wy: number, elevation?: ElevationField): Tile {
  if (elevation === undefined || elevation.maxLift === 0) return screenToHalfCell(wx, wy);
  let guess = screenToHalfCell(wx, wy);
  for (let pass = 0; pass < PICK_ELEVATION_PASSES; pass++) {
    const lift = elevation.liftAtNode(guess.col, guess.row);
    const next = screenToHalfCell(wx, wy + lift);
    if (next.col === guess.col && next.row === guess.row) return next;
    guess = next;
  }
  return guess;
}

/** A map drawn on a canvas: what a client point is turned into the node drawn there through. */
export interface MapViewport {
  readonly canvas: HTMLCanvasElement;
  /** The renderer's device px per screen px. */
  readonly resolution: number;
  readonly camera: Camera;
  readonly elevation?: ElevationField | undefined;
  /** In cells. */
  readonly mapSize: { readonly width: number; readonly height: number };
}

/** The half-cell node drawn under a client point, lifted ground included; null off the map. */
export function clientToTile(view: MapViewport, clientX: number, clientY: number): Tile | null {
  const screen = clientToScreen(view.canvas, view.resolution, clientX, clientY);
  const world = screenToWorld(view.camera, screen.x, screen.y);
  const tile = worldToTile(world.x, world.y, view.elevation);
  // `worldToTile` yields half-cell nodes, so the bound is the node grid, not the cell grid.
  const bounds = nodeBounds(view.mapSize);
  if (tile.col < 0 || tile.col >= bounds.width || tile.row < 0 || tile.row >= bounds.height) return null;
  return tile;
}

/** Clamp a tile to `[0,width) x [0,height)`, so a click off the map still yields a legal cell. */
export function clampTile(tile: Tile, width: number, height: number): Tile {
  return {
    col: Math.max(0, Math.min(width - 1, tile.col)),
    row: Math.max(0, Math.min(height - 1, tile.row)),
  };
}

/**
 * The half-cell node bounds of a cell map: cell `(c, r)` owns the 2x2 node block `(2c..2c+1, 2r..2r+1)`,
 * so the node grid spans `[0, 2*cells)` per axis. The app-side owner of that convention.
 */
export function nodeBounds(mapSize: { readonly width: number; readonly height: number }): {
  width: number;
  height: number;
} {
  return { width: mapSize.width * 2, height: mapSize.height * 2 };
}

/** The node band covering an inclusive cell range; each cell contributes its whole 2x2 node block. */
export function nodeBandOfCells(cells: {
  readonly minCol: number;
  readonly maxCol: number;
  readonly minRow: number;
  readonly maxRow: number;
}): { minCol: number; maxCol: number; minRow: number; maxRow: number } {
  return {
    minCol: cells.minCol * 2,
    maxCol: cells.maxCol * 2 + 1,
    minRow: cells.minRow * 2,
    maxRow: cells.maxRow * 2 + 1,
  };
}

/**
 * Half-width, upward and downward reach (world px) of the fallback click box around a target's feet
 * anchor; a standing sprite reaches further up than down. Approximation: generous click-usability
 * magnitudes, not the per-type footprint.
 */
const PICK_BOX = {
  settler: { halfW: 18, up: 42, down: 12 },
  building: { halfW: 44, up: 104, down: 22 },
  palisade: { halfW: 12, up: 72, down: 8 },
  // A road plot is 15 px across and 10 deep and lies flat; the exact plot bounds, grown a little,
  // normally stand in.
  roadsite: { halfW: 9, up: 6, down: 7 },
  // A cart is settler-sized, a ship or catapult wider; the exact sprite bounds normally stand in.
  vehicle: { halfW: 40, up: 64, down: 16 },
  resource: { halfW: 28, up: 64, down: 12 },
  // The guidepost bob is 22x72 native px; a slim box keeps it clickable without swallowing the ground beside it.
  signpost: { halfW: 14, up: 76, down: 8 },
  // The magical chest bob is 78x53 native px, the wooden one smaller; the larger sizes the box.
  chest: { halfW: 39, up: 53, down: 10 },
  // A goods heap is a low, wide bob; the exact sprite bounds normally stand in for this box.
  pile: { halfW: 18, up: 26, down: 8 },
} as const;

/** Whether the world-px point lands on `t`: inside its box, and on a solid texel where it has a pixel
 *  test. */
export function hitsTarget(t: Pickable, wx: number, wy: number): boolean {
  if (!containsTargetPoint(t.kind ?? 'settler', t.x, t.y, t.box, wx, wy)) return false;
  return t.pixelHit?.(wx, wy) ?? true;
}

/** Shared click/hover geometry. Margin grows exact sprite bounds only; fallback boxes keep their size. */
export function containsTargetPoint(
  kind: NonNullable<Pickable['kind']>,
  x: number,
  y: number,
  box: EntityBounds | undefined,
  wx: number,
  wy: number,
  margin = 0,
): boolean {
  if (box !== undefined) {
    return (
      wx >= box.minX - margin && wx <= box.maxX + margin && wy >= box.minY - margin && wy <= box.maxY + margin
    );
  }
  const fallback = PICK_BOX[kind];
  return Math.abs(wx - x) <= fallback.halfW && wy >= y - fallback.up && wy <= y + fallback.down;
}

/** Whether `a` is drawn over `b`: the larger screen `y` is drawn last, tie-broken by the higher entity id. */
export function drawnInFront(a: Pick<Pickable, 'y' | 'ref'>, b: Pick<Pickable, 'y' | 'ref'>): boolean {
  return a.y > b.y || (a.y === b.y && a.ref > b.ref);
}

type Hit = Pick<Pickable, 'ref' | 'y' | 'kind' | 'faded'>;

function frontmost<T extends Hit>(hits: readonly T[]): T | null {
  let best: T | null = null;
  for (const hit of hits) if (best === null || drawnInFront(hit, best)) best = hit;
  return best;
}

/** A wall or a post fades in the see-through view as a house does. */
const fadesToo = (hit: Hit): boolean => hit.kind === 'palisade' || hit.kind === 'signpost';

/**
 * Which of the targets under one point a press takes: the frontmost, as a human sees it. Through
 * {@link Pickable.faded} houses it takes the frontmost unit, else what stands behind the rearmost house,
 * else that house; a wall or a post in front of the house is passed through with it.
 */
export function takenOf<T extends Hit>(hits: readonly T[]): T | null {
  let rearmost: T | null = null;
  for (const hit of hits)
    if (hit.faded === true && (rearmost === null || drawnInFront(rearmost, hit))) rearmost = hit;
  if (rearmost === null) return frontmost(hits);
  const house = rearmost;
  const past = hits.filter((hit) => hit.faded !== true && (!fadesToo(hit) || drawnInFront(house, hit)));
  return frontmost(past.filter((hit) => !fadesToo(hit))) ?? frontmost(past) ?? house;
}

/** The target a press at a world-px point takes, or `null` if none is there. */
export function topTargetAt(targets: readonly Pickable[], wx: number, wy: number): Pickable | null {
  return takenOf(targets.filter((target) => hitsTarget(target, wx, wy)));
}

export function pickTopAt(targets: readonly Pickable[], wx: number, wy: number): number | null {
  return topTargetAt(targets, wx, wy)?.ref ?? null;
}

/** A door marker under the point: the entity it picks, and its building's pre-lift screen y, the depth
 *  its stack draws at, so a unit with its feet further down the screen draws over it. */
export interface DoorMarkerPick {
  readonly ref: number;
  readonly depthY: number;
}

/**
 * The settler whose door-badge sign row sits under a world-px point, or `null` if none. Overlapping
 * stacks tie-break on the BUILDING's projected `y`, the key the badge layer sorts drawn stacks by;
 * tiebreaking on the post would hand the click to a chain the front house paints over.
 */
export function pickDoorBadgeRow(
  badges: readonly DoorBadge[],
  wx: number,
  wy: number,
  elevation?: ElevationField,
): DoorMarkerPick | null {
  let best: DoorMarkerPick | null = null;
  for (const badge of badges) {
    if (badge.rows.length === 0) continue;
    const anchor = badgeAnchor(badge, elevation);
    const row = signRowAt(badge.rows.length, wx - anchor.x, wy - anchor.y);
    if (row === null) continue;
    const settler = badge.rows[row]?.settler;
    if (settler === undefined) continue;
    if (best === null || anchor.depthY > best.depthY) best = { ref: settler, depthY: anchor.depthY };
  }
  return best;
}

/**
 * The building whose garrison flag sits under a world-px point, or `null` if none. The flag picks its
 * building: it hangs some 230 px above the tower's own pick box, so a click through it would otherwise
 * land on empty ground.
 */
export function pickGarrisonFlag(
  badges: readonly DoorBadge[],
  wx: number,
  wy: number,
  elevation?: ElevationField,
): DoorMarkerPick | null {
  let best: DoorMarkerPick | null = null;
  for (const badge of badges) {
    const { mast, depthY } = badgeAnchor(badge, elevation);
    if (mast === undefined || (best !== null && depthY <= best.depthY)) continue;
    if (!hitsGarrisonFlag(wx - mast.x, wy - mast.y)) continue;
    best = { ref: badge.id, depthY };
  }
  return best;
}

/**
 * Every target whose drawn bounds touch the world-px rectangle `(x0,y0)-(x1,y1)`, corners in any
 * order. Without drawn bounds, use the same kind box as point picking. Ids come back in input order.
 */
export function pickInRect(
  targets: readonly Pickable[],
  x0: number,
  y0: number,
  x1: number,
  y1: number,
): number[] {
  const minX = Math.min(x0, x1);
  const maxX = Math.max(x0, x1);
  const minY = Math.min(y0, y1);
  const maxY = Math.max(y0, y1);
  const out: number[] = [];
  for (const t of targets) {
    const fallback = PICK_BOX[t.kind ?? 'settler'];
    const box = t.box ?? {
      minX: t.x - fallback.halfW,
      maxX: t.x + fallback.halfW,
      minY: t.y - fallback.up,
      maxY: t.y + fallback.down,
    };
    if (box.maxX >= minX && box.minX <= maxX && box.maxY >= minY && box.minY <= maxY) {
      out.push(t.ref);
    }
  }
  return out;
}
