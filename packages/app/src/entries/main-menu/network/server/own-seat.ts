import { goBy } from '../../../../net/identity.js';
import { ownToken } from '../../../../net/own-token.js';
import { type StartedGame, startedGames } from '../../../../net/started-game.js';
import type { MeasuredRegions, RelayRegion } from './region-pings.js';
import type { RelayCandidate } from './way-in.js';

/** How often the link to the relay that holds the player's seat may fail before they are let in elsewhere: a seat is
 *  worth a few seconds more than a lobby. A design value. */
const SEAT_TRIES = 3;

/** The player's seat in a started game, whose token is this page's by now. */
export interface Seat {
  readonly region: RelayRegion;
  readonly game: StartedGame;
}

/** A seat of `account`, null for a mere nick, in a started game. The player gets it back on its relay alone: in the
 *  region `on` where one is named. Null as well for one that another page of this browser may play. */
export async function ownSeat(
  regions: Pick<MeasuredRegions, 'at'>,
  account: string | null,
  on?: string,
): Promise<Seat | null> {
  for (const game of startedGames(account)) {
    const region = regions.at(game.relay);
    if (region === null || (on !== undefined && region.id !== on)) continue;
    if (await ownToken(game.token)) return { region, game };
  }
  return null;
}

/** The relay with such a seat, to which this page goes as whoever has it from now on. */
export async function relayWithSeat(...asked: Parameters<typeof ownSeat>): Promise<RelayCandidate | null> {
  const seat = await ownSeat(...asked);
  if (seat === null) return null;
  goBy(seat.game);
  return { url: seat.region.url, known: true, tries: SEAT_TRIES };
}
