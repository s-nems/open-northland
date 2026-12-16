import type { MissionGoal, MissionNameRef, MissionNumberSource, MissionResult } from '@open-northland/data';

/**
 * The house-instance name kind, the one content name a line writes as plain text instead of a name
 * reference. The load-time join resolves it with the line's own level column; the app imports this
 * name so the two halves of that join cannot drift apart.
 */
export const MISSION_HOUSE_NAME_FIELD = 'houseName';
export const MISSION_LANDSCAPE_NAME_FIELD = 'landscape';

/**
 * A resolved house-instance name: the look the line names, a row of `content.buildingLooks`, and the
 * stage it stands at. One building typeId recurs across civilizations, so the type alone never says
 * whose house it is; the look does.
 */
export interface MissionHouseRef {
  readonly look: number;
  readonly stage: number;
}

/**
 * The decoded script as the simulation takes it: every content name a line wrote is already a numeric
 * typeId, so nothing in here joins against `ir.json` by name.
 */
type Resolved<T> = {
  readonly [K in keyof T]: K extends 'live'
    ? Readonly<Record<string, NumberSourceOp>> | undefined
    : T[K] extends MissionNameRef
      ? number
      : NonNullable<T[K]> extends MissionNameRef
        ? number | undefined
        : K extends typeof MISSION_HOUSE_NAME_FIELD
          ? MissionHouseRef
          : K extends typeof MISSION_LANDSCAPE_NAME_FIELD
            ? number
            : T[K];
};

/** One decoded opcode with its name arguments replaced by content ids. Distributes over the opcode
 *  union, so each member keeps its own `opcode` literal. */
export type ResolvedOp<U> = U extends object ? Resolved<U> : never;

/** Where a line reads a number from as it is judged or run. */
export type NumberSourceOp = ResolvedOp<MissionNumberSource>;

export type MissionGoalOp = ResolvedOp<MissionGoal>;

export type MissionResultOp = ResolvedOp<MissionResult>;

/** Whether `op` reads a place or a number from the running map, so its parameters alone do not say where
 *  it acts or how much it takes. */
export const readsLive = (op: MissionGoalOp | MissionResultOp): boolean =>
  op.at !== undefined || op.live !== undefined;

/** How many of a mission's goals must hold for its results to fire (`successfullif`). */
export const SUCCESSFUL_IF = {
  all: 0,
  any: 1,
  /** At least half, rounded up. */
  half: 2,
  none: 3,
} as const;

export interface MissionDefinition {
  /** A {@link SUCCESSFUL_IF} rule; any other value means the mission never holds. */
  readonly successfullIf: number;
  /** Active at load, which records the load clock as its activation. */
  readonly active: boolean;
  /** Listed in the mission window, which also needs a {@link description} to list it. */
  readonly visible: boolean;
  /** The goal text's id in the map's own string table; omitted for a `-1`, which lists nowhere. */
  readonly description?: number;
  /** The counter whose live value the goal text's first `%d` prints. */
  readonly descriptionCounter?: number;
  /** The seconds from the mission's activation whose time left the goal text's first `%t` prints. */
  readonly descriptionCountdown?: number;
  /** The one player whose mission window lists the goal text; absent, every player's does. */
  readonly descriptionPlayer?: number;
  readonly goals: readonly MissionGoalOp[];
  readonly results: readonly MissionResultOp[];
}

/**
 * A map's whole trigger script in authored order. A mission's position here is its index, the value
 * every `ActivateMission`, `CheckMission`, `IsMissionDone`, `IfMissionIsActive` and `SetVisible`
 * argument names.
 */
export interface MissionScript {
  readonly missions: readonly MissionDefinition[];
  /** Each counter's start value, by the index every counter line names; absent for none. */
  readonly counters?: readonly number[];
  /** The seats the session plays as another people than the map authored for them; absent when every
   *  seat plays the map's own. */
  readonly seatTribes?: readonly MissionSeatTribe[];
}

/**
 * A seat played as another civilization. The world build already moved everything the script hands
 * the seat; a handover that still delivers its authored people moves them then (`docs/formats/MISSIONS.md`,
 * "Seats played as another civilization").
 */
export interface MissionSeatTribe {
  readonly player: number;
  readonly authored: number;
  readonly chosen: number;
}

/** Whether `held` of `total` goals satisfies the rule (`MISSIONS.md`, "Execution model"). A mission
 *  with no goals holds under every rule but `any`; a value outside the four never holds. */
export function ruleSatisfied(rule: number, held: number, total: number): boolean {
  switch (rule) {
    case SUCCESSFUL_IF.all:
      return held === total;
    case SUCCESSFUL_IF.any:
      return held > 0;
    case SUCCESSFUL_IF.half:
      return held >= Math.ceil(total / 2);
    case SUCCESSFUL_IF.none:
      return held === 0;
    default:
      return false;
  }
}
