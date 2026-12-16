import { missionCounters, missionRecords, missionTickOfClock } from '../../components/index.js';
import { TICKS_PER_SECOND } from '../../core/loop.js';
import type { World } from '../../ecs/world.js';
import type { MissionScript } from './script.js';

/** One mission as the mission window lists it: the goal text's string id when the author gave one,
 *  and the flags the window's markers read. */
export interface MissionStatus {
  readonly index: number;
  readonly description: number | undefined;
  /** The live value of the counter the goal text's first `%d` prints; absent for a text of none. */
  readonly counter?: number;
  /** The goal text's countdown, which its first `%t` prints: its length, and the tick it reaches zero
   *  on, absent while the mission was never switched on and the whole length is left. Absent for a
   *  text without one. */
  readonly countdown?: { readonly seconds: number; readonly endsAtTick?: number };
  /** The one seat whose mission window lists the goal text; absent, every seat's does. */
  readonly seat?: number;
  readonly visible: boolean;
  readonly active: boolean;
  /** Whether the mission has fired or its last check satisfied its rule. */
  readonly done: boolean;
  readonly firstFiredTick: number | undefined;
  readonly lastFiredTick: number | undefined;
  readonly fireCount: number;
}

/** Every mission of the script with its live flags, in script order; a mission the system has not
 *  initialised yet reads its authored flags. */
export function missionStatus(world: World, script: MissionScript | undefined): MissionStatus[] {
  if (script === undefined) return [];
  const records = missionRecords(world);
  const counters = missionCounters(world);
  return script.missions.map((definition, index) => {
    const record = records[index];
    const counted = definition.descriptionCounter;
    // Before the script loads its counters read their start values.
    const counter =
      counted === undefined ? undefined : (counters[counted] ?? script.counters?.[counted] ?? 0);
    const seconds = definition.descriptionCountdown;
    // A countdown runs from the last switch on, as `TimeGone` counts (activation clock 0: never on).
    const activated = record !== undefined && record.activationClock > 0;
    const countdown =
      seconds === undefined
        ? undefined
        : activated
          ? {
              seconds,
              endsAtTick: missionTickOfClock(world, record.activationClock) + seconds * TICKS_PER_SECOND,
            }
          : { seconds };
    return {
      index,
      description: definition.description,
      ...(counter === undefined ? {} : { counter }),
      ...(countdown === undefined ? {} : { countdown }),
      ...(definition.descriptionPlayer === undefined ? {} : { seat: definition.descriptionPlayer }),
      visible: record?.visible ?? definition.visible,
      active: record?.active ?? definition.active,
      done: record !== undefined && (record.evaluated || (record.fireCount ?? 0) > 0),
      firstFiredTick: record?.firstFiredTick,
      lastFiredTick: record?.lastFiredTick,
      fireCount: record?.fireCount ?? 0,
    };
  });
}
