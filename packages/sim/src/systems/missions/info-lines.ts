import { INFO_COUNT_ENEMIES } from '@open-northland/data';
import {
  hostileMaskOf,
  hostilePlayerMasks,
  INFO_COUNT_OWN,
  type InfoLineCounted,
  infoLinesOf,
  MAX_PLAYERS,
  missionCounters,
  sharedInfoLinesOf,
} from '../../components/index.js';
import type { World } from '../../ecs/world.js';
import type { ContentContext } from '../context.js';
import { countPlayersGoodsInArea } from './goals/goods.js';
import {
  countHousesInArea,
  countHumansInArea,
  countPlayersAnimalsInArea,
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
    const seats = countedPlayers(world, player, line.counted);
    let count = 0;
    switch (line.kind) {
      case 'text':
        break;
      case 'goods':
        count = countPlayersGoodsInArea(world, ctx, seats, line.target, point, range);
        break;
      case 'houses':
        count = sumOver(seats, (seat) => countHousesInArea(world, seat, line.target, point, range));
        break;
      case 'humans':
        count = sumOver(seats, (seat) => countHumansInArea(world, seat, point, range));
        break;
      case 'soldiers':
        count = sumOver(seats, (seat) => countSoldiersInArea(world, ctx, seat, point, range));
        break;
      case 'animals':
        count = countPlayersAnimalsInArea(world, seats, line.target, point, range);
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

/** The players whose units a line `reader` reads tallies: the reader, the one player the line names,
 *  or every player at enemy stance with the reader, either way. */
function countedPlayers(world: World, reader: number, counted: InfoLineCounted): number[] {
  if (counted === INFO_COUNT_OWN) return [reader];
  if (counted !== INFO_COUNT_ENEMIES) return [counted];
  const enemies = hostileMaskOf(hostilePlayerMasks(world), reader);
  const players: number[] = [];
  for (let seat = 0; seat < MAX_PLAYERS; seat++) if ((enemies & (1 << seat)) !== 0) players.push(seat);
  return players;
}

function sumOver(players: readonly number[], count: (player: number) => number): number {
  let total = 0;
  for (const player of players) total += count(player);
  return total;
}
