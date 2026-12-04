import type { ErasedRegion, FiringPostLookup } from '@open-northland/render';
import {
  GARRISON_FINIALS,
  PLACED_GARRISON_MASTS,
  type PlacedGarrisonMast,
  TOWER_FIRING_POSTS,
} from '../../catalog/building-tweaks.js';
import type { BuildingFlagPointRow, ContentIr } from '../ir/rows.js';
import type { LookSource } from './look-art.js';

/** A building's marker anchor in screen px from its bob draw anchor, +y down. */
export interface FlagPoint {
  readonly x: number;
  readonly y: number;
}

/** A garrison mast, the height from which down its flag draws behind the building, and the finial the
 *  flag replaces. */
export interface MastPoint extends FlagPoint {
  readonly behindFrom?: number;
  readonly replaces?: ErasedRegion;
}

/** A look's sign post and garrison mast, as its house record authors them. */
export interface BuildingSignAnchors {
  readonly flagPoint?: FlagPoint | undefined;
  readonly mastPoint?: MastPoint | undefined;
}

/** A flag-point row, or a garrison mast the catalog places where the record authors none. */
type MastRow = Pick<BuildingFlagPointRow, 'x' | 'y' | 'level'> & Pick<PlacedGarrisonMast, 'behindFrom'>;

/** A look's sign anchors at a house's `Building.level`; an undefined or out-of-range level takes the last
 *  stage, as the body does. */
export type LookSignAnchors = (look: number, level: number | undefined) => BuildingSignAnchors;

/**
 * Each look's sign anchors, by look row and stage: its record's `GfxFlagPoint` (`buildingFlagPoints`) and
 * `gfxsoldierflagpoint` (`buildingSoldierFlagPoints`) at the stage's record level, else the record's top
 * level's, else the mast `PLACED_GARRISON_MASTS` places on the record. The points are pixel offsets on
 * that record's body at that level, so a look whose record authors none keeps the caller's derived
 * anchor rather than borrowing another body's.
 */
export function lookSignAnchors(
  ir: ContentIr | null,
  sources: readonly (LookSource | undefined)[],
): LookSignAnchors {
  const anchors = sources.map((source): readonly BuildingSignAnchors[] => {
    if (source === undefined) return [];
    const ofRecord = (rows: readonly BuildingFlagPointRow[] | undefined): BuildingFlagPointRow[] =>
      (rows ?? []).filter(
        (row) =>
          row.tribeId === source.record.tribeId &&
          row.typeId === source.typeId &&
          row.editName === source.record.editName,
      );
    const flags = ofRecord(ir?.buildingFlagPoints);
    const masts = ofRecord(ir?.buildingSoldierFlagPoints);
    const placed = PLACED_GARRISON_MASTS.get(source.record.editName);
    const replaces = GARRISON_FINIALS.get(source.record.editName);
    return source.stageLevels.map((level): BuildingSignAnchors => {
      const flagPoint = pointAt(flags, level);
      const mast: MastRow | undefined =
        pointAt(masts, level) ?? (placed === undefined ? undefined : { ...placed, level });
      return {
        ...(flagPoint !== undefined ? { flagPoint: { x: flagPoint.x, y: flagPoint.y } } : {}),
        ...(mast !== undefined
          ? {
              mastPoint: {
                x: mast.x,
                y: mast.y,
                ...(mast.behindFrom !== undefined ? { behindFrom: mast.behindFrom } : {}),
                ...(replaces !== undefined ? { replaces } : {}),
              },
            }
          : {}),
      };
    });
  });
  return (look, level) => {
    const stages = anchors[look];
    const source = sources[look];
    if (stages === undefined || source === undefined) return {};
    const last = stages.length - 1;
    const stage = level === undefined ? last : level - source.level;
    return stages[stage >= 0 && stage <= last ? stage : last] ?? {};
  };
}

/** The record's point at `level`, else at its top level. */
function pointAt<T extends MastRow>(rows: readonly T[], level: number): T | undefined {
  return topPoint(rows.filter((row) => row.level === level)) ?? topPoint(rows);
}

/** The record's point at its highest level, the lowest offset breaking a tie. */
function topPoint<T extends MastRow>(rows: readonly T[]): T | undefined {
  let best: T | undefined;
  for (const r of rows) {
    if (
      best === undefined ||
      r.level > best.level ||
      (r.level === best.level && (r.x < best.x || (r.x === best.x && r.y < best.y)))
    ) {
      best = r;
    }
  }
  return best;
}

/** The firing post of each look whose record `TOWER_FIRING_POSTS` measures; any other building keeps
 *  the renderer's default post. */
export function firingPostLookup(sources: readonly (LookSource | undefined)[]): FiringPostLookup {
  const posts = sources.map((source) =>
    source === undefined ? undefined : TOWER_FIRING_POSTS.get(source.record.editName),
  );
  return (look) => posts[look];
}
