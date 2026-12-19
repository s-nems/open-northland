import { INT32_MAX, type MissionPlaceNow, type MissionPoint } from '@open-northland/data';
import { isCasualtySource, sourcedCasualties } from './goals/casualties.js';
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
import type { MissionResultOp, NumberSourceOp } from './script.js';
import { groupPoint, type MissionKind, missionMembers } from './targets.js';

const GROUP_KINDS = {
  people: 'human',
  vehicles: 'vehicle',
  buildings: 'house',
  animals: 'animal',
} as const satisfies Readonly<Record<string, MissionKind>>;

/** What a line may carry of ours that the game reads as it judges or runs it. */
interface LiveLine {
  readonly live?: Readonly<Record<string, NumberSourceOp>> | undefined;
  readonly at?: readonly MissionPlaceNow[] | undefined;
}

/**
 * Our lines: `op` with what it reads from the running map written over the parameters that stand for it,
 * every place that moves where it stands and every number what it counts, so a goal or an executor never
 * tells either from a written one. Undefined where one of its places stands nowhere, its group having no
 * member on the map: the goal then fails and the result does nothing. Called once per judging and per
 * run, so a line that writes to what it reads sees it from before it ran.
 */
export function lineNow<Op extends LiveLine>(pass: MissionPass, op: Op): Op | undefined {
  if (op.live === undefined) return op.at === undefined ? op : withPlacesNow(pass, op);
  const placed = withPlacesNow(pass, op);
  if (placed === undefined) return undefined;
  const read: Record<string, number> = {};
  for (const [param, written] of Object.entries(op.live)) {
    const source = 'at' in written ? withPlacesNow(pass, written) : written;
    if (source === undefined) return undefined;
    read[param] = liveNumber(pass, source);
  }
  return { ...placed, ...read };
}

/** `op` with each place that moves at the point it stands on now, or undefined where one stands nowhere. */
function withPlacesNow<Op extends Pick<LiveLine, 'at'>>(pass: MissionPass, op: Op): Op | undefined {
  const read: Record<string, unknown> = {};
  for (const place of op.at ?? []) {
    const [first, second] = place.params;
    if (place.kind === 'moved') {
      // A place no line moved yet stands on its own node, which the parameters hold.
      const moved = pass.movedPlaces.find((each) => each.place === place.place);
      if (moved !== undefined) write(read, first, second, moved);
      continue;
    }
    const at = groupPoint(pass.world, GROUP_KINDS[place.groupKind], place.group);
    if (at === undefined) return undefined;
    write(read, first, second, at);
  }
  return { ...op, ...read };
}

function write(
  params: Record<string, unknown>,
  first: string,
  second: string | undefined,
  { hx, hy }: MissionPoint,
): void {
  if (second === undefined) params[first] = { hx, hy };
  else {
    params[first] = hx;
    params[second] = hy;
  }
}

type MovePlaceOp = Extract<MissionResultOp, { opcode: 'MovePlace' }>;

/** Our line: the place stands from now on where the group stands; a group with no member on the map
 *  leaves it where it was. */
export function movePlace(pass: MissionPass, op: MovePlaceOp): void {
  const at = groupPoint(pass.world, GROUP_KINDS[op.groupKind], op.group);
  if (at === undefined) return;
  const { movedPlaces } = pass;
  const held = movedPlaces.find((each) => each.place === op.place);
  if (held === undefined) {
    movedPlaces.push({ place: op.place, hx: at.hx, hy: at.hy });
    movedPlaces.sort((a, b) => a.place - b.place);
  } else {
    held.hx = at.hx;
    held.hy = at.hy;
  }
}

/** What `source` counts now; 0 for a counter the script lacks. */
function liveNumber(pass: MissionPass, source: NumberSourceOp): number {
  if (source.kind === 'counter') return pass.counters[source.counter] ?? 0;
  if (source.kind === 'group')
    return missionMembers(pass.world, GROUP_KINDS[source.groupKind], source.group).length;
  if (isCasualtySource(source)) return sourcedCasualties(pass.world, source);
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
