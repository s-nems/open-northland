import {
  type BuildingFootprint,
  type ContentSet,
  type FootprintCell,
  footprintCellDx,
  footprintCellMaxAbsDx,
} from '@open-northland/data';
import { lookOfType } from '../../core/content-index/looks.js';
import { contentIndex } from '../../core/content-index.js';
import type { NodeId, TerrainGraph } from '../../nav/terrain/index.js';
import { type HouseKey, houseLookOf } from '../readviews/house.js';

/** Whether two cell sets hold exactly the same nodes - the blocked-set memo verifiers' held-vs-fresh
 *  compare. */
export function sameCells(a: ReadonlySet<NodeId>, b: ReadonlySet<NodeId>): boolean {
  if (a.size !== b.size) return false;
  for (const cell of a) if (!b.has(cell)) return false;
  return true;
}

/** Whether a per-node count array is positive exactly on `cells`, the invariant a counted walk-block
 *  layer's overlay reads rely on. */
export function countsMatchCells(counts: Uint16Array, cells: ReadonlySet<NodeId>): boolean {
  let positive = 0;
  for (const count of counts) if (count > 0) positive++;
  if (positive !== cells.size) return false;
  for (const cell of cells) if ((counts[cell] ?? 0) === 0) return false;
  return true;
}

/** The footprint `house` stands on: its look's. */
export function houseFootprintOf(content: ContentSet, house: HouseKey): BuildingFootprint | undefined {
  return houseLookOf(content, house)?.footprint;
}

/** The footprint `house` stands on once raised to `targetType`, a tier of its upgrade chain: the look it
 *  takes then ({@link lookOfType}). */
export function houseUpgradeFootprintOf(
  content: ContentSet,
  house: HouseKey,
  targetType: number,
): BuildingFootprint | undefined {
  const look = houseLookOf(content, house);
  return look === undefined
    ? undefined
    : lookOfType(contentIndex(content).looks, look, targetType)?.footprint;
}

/** Translate a footprint cell list onto an anchor node, applying the odd-row parity shift
 *  (`footprintCellDx`) and dropping cells outside the terrain grid, so a border-hugging building simply
 *  blocks or reserves fewer cells than its template. */
export function translatedCells(
  terrain: TerrainGraph,
  cells: readonly FootprintCell[],
  anchorX: number,
  anchorY: number,
): NodeId[] {
  const out: NodeId[] = [];
  for (const c of cells) {
    const x = anchorX + footprintCellDx(anchorY, c);
    const y = anchorY + c.dy;
    if (terrain.inBounds(x, y)) out.push(terrain.nodeAt(x, y));
  }
  return out;
}

/** The door node of `footprint` anchored at `(anchorX, anchorY)`, or null when it has no door or the door
 *  lies off the grid. */
export function doorNodeOf(
  terrain: TerrainGraph,
  footprint: BuildingFootprint | undefined,
  anchorX: number,
  anchorY: number,
): NodeId | null {
  const door = footprint?.door;
  if (door === undefined) return null;
  const x = anchorX + footprintCellDx(anchorY, door);
  const y = anchorY + door.dy;
  return terrain.inBounds(x, y) ? terrain.nodeAt(x, y) : null;
}

/** The 1-cell footprint a footprint-less building presents to placement checks. */
export const ANCHOR_ONLY: readonly FootprintCell[] = [{ dx: 0, dy: 0 }];

/** Ground a standing building reserves against fields, including walkable margins under its art. */
export function buildingFieldZone(content: ContentSet, house: HouseKey): readonly FootprintCell[] {
  return fieldZoneOf(houseFootprintOf(content, house));
}

function fieldZoneOf(footprint: BuildingFootprint | undefined): readonly FootprintCell[] {
  if (footprint?.reserved.length) return footprint.reserved;
  if (footprint?.blocked.length) return footprint.blocked;
  return ANCHOR_ONLY;
}

const fieldZoneReaches = new WeakMap<ContentSet, number>();

/** The Chebyshev bound of every look's {@link buildingFieldZone} in `content`: the box a building-index
 *  query spans to hold every building whose zone can cover a node. */
export function fieldZoneReach(content: ContentSet): number {
  let reach = fieldZoneReaches.get(content);
  if (reach === undefined) {
    reach = 0;
    for (const look of contentIndex(content).looks.byId)
      for (const c of fieldZoneOf(look.footprint))
        reach = Math.max(reach, footprintCellMaxAbsDx(c), Math.abs(c.dy));
    fieldZoneReaches.set(content, reach);
  }
  return reach;
}

/** The cells the walls of `buildingType` own, anchor-relative: its family body (a level-0 house reserves
 *  its top tier's space), or the bare anchor for a footprint-less type. No marker stands there: the
 *  OBSTACLE channel refuses one, and a placement pushes a standing one off, so the two cannot disagree. */
export function buildingFlagBody(content: ContentSet, house: HouseKey): readonly FootprintCell[] {
  const fp = houseFootprintOf(content, house);
  return fp?.familyBody.length ? fp.familyBody : ANCHOR_ONLY;
}

/** {@link buildingFlagBody} as the nodes of a building anchored at `(anchorHx, anchorHy)`. */
export function buildingFlagBodyNodes(
  content: ContentSet,
  terrain: TerrainGraph,
  house: HouseKey,
  anchorHx: number,
  anchorHy: number,
): Set<NodeId> {
  return new Set(translatedCells(terrain, buildingFlagBody(content, house), anchorHx, anchorHy));
}

/** A building's reserved build-exclusion zone as {@link NodeId}s. See {@link reservedZoneOf}. */
export interface ReservedZone {
  readonly zone: ReadonlySet<NodeId>;
  /** Chebyshev bound of the reserved cells - the box `reach` a region-index `near` query must span to be a
   *  provable superset of the zone. */
  readonly reach: number;
}

/**
 * The reserved build-exclusion zone of a building anchored at half-cell `(anchorHx, anchorHy)`: its type's
 * `reserved` footprint cells, or the bare anchor for a footprint-less type, translated onto the anchor.
 * Undefined when the zone is empty, which needs a fully off-grid anchor.
 */
export function reservedZoneOf(
  content: ContentSet,
  terrain: TerrainGraph,
  house: HouseKey,
  anchorHx: number,
  anchorHy: number,
): ReservedZone | undefined {
  const cells = houseFootprintOf(content, house)?.reserved ?? ANCHOR_ONLY;
  const zone = new Set<NodeId>(translatedCells(terrain, cells, anchorHx, anchorHy));
  if (zone.size === 0) return undefined;
  let reach = 0;
  for (let i = 0; i < cells.length; i++) {
    const c = cells[i];
    if (c === undefined) continue;
    reach = Math.max(reach, footprintCellMaxAbsDx(c), Math.abs(c.dy));
  }
  return { zone, reach };
}
