import { infoLinesOf, missionCounters, sharedInfoLinesOf } from '../../components/index.js';
import type { World } from '../../ecs/world.js';
import type { ContentContext } from '../context.js';
import { countGoodsInArea } from './goals/goods.js';
import {
  countAnimalsInArea,
  countHousesInArea,
  countHumansInArea,
  countSoldiersInArea,
} from './goals/proximity.js';

/** One of a player's set info lines as the display prints it: the string, the live count its first
 *  `%d` takes (zero for a plain string) and the `extra` its second one takes. A countdown line names the
 *  tick its `%t` reaches zero on, so the display counts the time left on its own clock. */
export interface InfoLineView {
  readonly index: number;
  readonly stringId: number;
  readonly count: number;
  readonly extra: number;
  readonly endsAtTick?: number;
}

/** The player's set info lines, ascending by line, each with its tally as of now; for a viewer of no
 *  seat (`null`) the lines every player shares. A read over the population per counting line, so a
 *  caller reads it once per tick. */
export function infoLines(world: World, ctx: ContentContext, player: number | null): InfoLineView[] {
  if (player === null)
    return sharedInfoLinesOf(world).map(({ index, line }) =>
      line.kind === 'countdown'
        ? { index, stringId: line.stringId, count: 0, extra: line.extra, endsAtTick: line.target }
        : {
            index,
            stringId: line.stringId,
            count: line.kind === 'counter' ? (missionCounters(world)[line.target] ?? 0) : 0,
            extra: line.extra,
          },
    );
  return infoLinesOf(world, player).map(({ index, line }) => {
    const { point, range } = line;
    let count = 0;
    switch (line.kind) {
      case 'text':
        break;
      case 'goods':
        count = countGoodsInArea(world, ctx, player, line.target, point, range);
        break;
      case 'houses':
        count = countHousesInArea(world, player, line.target, point, range);
        break;
      case 'humans':
        count = countHumansInArea(world, player, point, range);
        break;
      case 'soldiers':
        count = countSoldiersInArea(world, ctx, player, point, range);
        break;
      case 'animals':
        count = countAnimalsInArea(world, player, line.target, point, range);
        break;
      case 'counter':
        count = missionCounters(world)[line.target] ?? 0;
        break;
      case 'countdown':
        return { index, stringId: line.stringId, count, extra: line.extra, endsAtTick: line.target };
    }
    return { index, stringId: line.stringId, count, extra: line.extra };
  });
}
