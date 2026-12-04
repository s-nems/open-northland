import { missionCounters, missionRecords } from '../../components/index.js';
import type { World } from '../../ecs/world.js';
import type { MissionScript } from './script.js';

/** One mission as the mission window lists it: the goal text's string id when the author gave one,
 *  and the flags the window's markers read. */
export interface MissionStatus {
  readonly index: number;
  readonly description: number | undefined;
  /** The live value of the counter the goal text's first `%d` prints; absent for a text of none. */
  readonly counter?: number;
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
    return {
      index,
      description: definition.description,
      ...(counter === undefined ? {} : { counter }),
      visible: record?.visible ?? definition.visible,
      active: record?.active ?? definition.active,
      done: record !== undefined && (record.evaluated || (record.fireCount ?? 0) > 0),
      firstFiredTick: record?.firstFiredTick,
      lastFiredTick: record?.lastFiredTick,
      fireCount: record?.fireCount ?? 0,
    };
  });
}
