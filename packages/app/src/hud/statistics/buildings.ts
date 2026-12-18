import type { WorldSnapshot } from '@open-northland/sim';
import { isFinishedBuilding, settlerJobType, staffOf } from '@open-northland/world/game/snapshot/index';
import {
  type BuildingStatusRead,
  buildingStatusRead,
  ownedBuildingsOfType,
} from '../details-panel/model/building.js';
import type { UnitPanelModelContext } from '../details-panel/model/context.js';

/**
 * What one of the seat's buildings is doing, in the words of its window's status strip folded to one
 * short reason: making goods, being raised, or stopped for the first cause the strip names.
 */
export type BuildingState =
  | { readonly kind: 'working' }
  | { readonly kind: 'site' }
  | { readonly kind: 'noWorker' }
  | { readonly kind: 'missingInput'; readonly goodType: number }
  | { readonly kind: 'outputFull' }
  /** Any other stall: the strip's own label. */
  | { readonly kind: 'stopped'; readonly label: string };

export interface LiveBuilding {
  readonly id: number;
  readonly type: number;
  readonly state: BuildingState;
  /** The window's whole status line, for a tooltip. */
  readonly status: string;
}

/** A finished building and the trades of the people it employs, one entry each; null for a person
 *  without one. */
export interface BuildingStaffing {
  readonly id: number;
  readonly type: number;
  readonly staff: readonly (number | null)[];
}

/** The viewed seat's buildings, read off the snapshot indexes, only for the types asked about. */
export interface StatisticsBuildings {
  /** `seat`'s buildings of `types`, ascending by id within a type, with their states. */
  states(seat: number, types: readonly number[]): readonly LiveBuilding[];
  /** How many buildings of each of `types` `seat` has, sites included. */
  counts(seat: number, types: readonly number[]): ReadonlyMap<number, number>;
  /** `seat`'s finished buildings of `types`, ascending by id within a type, with their staff's trades. */
  staffing(seat: number, types: readonly number[]): readonly BuildingStaffing[];
  /** Moves when an answer a state reads lands, such as a worker's diagnosis asked by the last read. */
  version(): number;
}

/** The short reason of a status strip, by the strip's own order: a site, then any state the strip reads
 *  as fine (a running craft, a house simply standing), the alarm, a temple's or a tower's own trouble
 *  under the strip's label, then missing hands and the worker's diagnosis. */
export function buildingState(read: BuildingStatusRead): BuildingState {
  const { status, inputs, work } = read;
  if (inputs.site !== null) return { kind: 'site' };
  if (status.tone !== 'trouble') return { kind: 'working' };
  if (inputs.alarm !== null || inputs.blessing !== null || inputs.garrison !== null) {
    return { kind: 'stopped', label: status.label };
  }
  if (inputs.seats === 0) return { kind: 'noWorker' };
  const missing = work?.kind === 'waitingInput' ? work.missingInputs[0] : undefined;
  if (missing !== undefined) return { kind: 'missingInput', goodType: missing.goodType };
  if (work?.kind === 'outputFull') return { kind: 'outputFull' };
  return { kind: 'stopped', label: status.label };
}

function statusLine(read: BuildingStatusRead): string {
  return read.status.detail === null ? read.status.label : `${read.status.label} · ${read.status.detail}`;
}

/** The reader over the session's latest snapshot and the details panels' model context, which exists once
 *  the unit controls mount; before that no building is read. */
export function snapshotBuildings(
  snapshot: () => WorldSnapshot,
  context: () => UnitPanelModelContext | undefined,
  answersVersion: () => number,
): StatisticsBuildings {
  return {
    states(seat, types) {
      const ctx = context();
      if (ctx === undefined) return [];
      const shot = snapshot();
      return types.flatMap((type) =>
        ownedBuildingsOfType(shot, seat, type).map((ent) => {
          const read = buildingStatusRead(ctx, shot, ent);
          return { id: ent.id, type, state: buildingState(read), status: statusLine(read) };
        }),
      );
    },
    counts(seat, types) {
      const shot = snapshot();
      return new Map(types.map((type) => [type, ownedBuildingsOfType(shot, seat, type).length]));
    },
    staffing(seat, types) {
      const shot = snapshot();
      return types.flatMap((type) =>
        ownedBuildingsOfType(shot, seat, type)
          .filter(isFinishedBuilding)
          .map((ent) => ({
            id: ent.id,
            type,
            staff: staffOf(shot, ent.id).map((worker) => settlerJobType(worker) ?? null),
          })),
      );
    },
    version: answersVersion,
  };
}
