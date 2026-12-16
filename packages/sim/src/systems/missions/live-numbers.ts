import { INT32_MAX } from '@open-northland/data';
import { countGoodsInArea } from './goals/goods.js';
import {
  countAnimalsInArea,
  countCiviliansInArea,
  countHousesInArea,
  countHumansInArea,
  countSoldiersInArea,
} from './goals/proximity.js';
import { countVehiclesInArea } from './goals/vehicles.js';
import type { MissionPass } from './pass.js';
import type { NumberSourceOp } from './script.js';
import { type MissionKind, missionMembers } from './targets.js';

const GROUP_KINDS = {
  people: 'human',
  vehicles: 'vehicle',
  buildings: 'house',
  animals: 'animal',
} as const satisfies Readonly<Record<string, MissionKind>>;

/**
 * Our lines: `op` with every number it reads from the map written over the parameter that stands for it,
 * so a goal or an executor never tells a read number from a written one. Called once per judging and
 * per run: a line that writes to what it counts sees the count from before it ran.
 */
export function withLiveNumbers<
  Op extends { readonly live?: Readonly<Record<string, NumberSourceOp>> | undefined },
>(pass: MissionPass, op: Op): Op {
  if (op.live === undefined) return op;
  const read: Record<string, number> = {};
  for (const [param, source] of Object.entries(op.live)) read[param] = liveNumber(pass, source);
  return { ...op, ...read };
}

/** What `source` counts now; 0 for a counter the script lacks. */
function liveNumber(pass: MissionPass, source: NumberSourceOp): number {
  if (source.kind === 'counter') return pass.counters[source.counter] ?? 0;
  if (source.kind === 'group')
    return missionMembers(pass.world, GROUP_KINDS[source.groupKind], source.group).length;
  const { world, ctx } = pass;
  const { player, point } = source;
  // No place of a map lies farther than any range reaches.
  const range = source.wholeMap ? INT32_MAX : source.range;
  switch (source.kind) {
    case 'people':
      return countHumansInArea(world, player, point, range);
    case 'soldiers':
      return countSoldiersInArea(world, ctx, player, point, range);
    case 'civilians':
      return countCiviliansInArea(world, ctx, player, point, range);
    case 'goods':
      return countGoodsInArea(world, ctx, player, source.good, point, range);
    case 'buildings':
      return countHousesInArea(world, player, source.houseType, point, range);
    case 'vehicles':
      return countVehiclesInArea(world, player, source.vehicleType, point, range);
    case 'animals':
      return countAnimalsInArea(world, player, source.tribe, point, range);
  }
}
