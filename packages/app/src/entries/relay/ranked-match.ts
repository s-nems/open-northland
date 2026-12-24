import { pageApi } from '@open-northland/client-shell/api/page';
import { RankedApi } from '@open-northland/client-shell/api/ranked';
import type { RelayClientView } from '@open-northland/net-client';
import type { RankedResultDeps } from '../../hud/dom/ranked/result.js';
import type { NetworkConnection } from '../../net/connection.js';
import type { RankedMatchSource } from '../../view/net/ranked/index.js';
import { ticketFor } from '../main-menu/network/ranked/ticket.js';
import type { RankingWindow } from '../main-menu/ranked/index.js';
import { replaySearch } from '../main-menu/saves/replay-play.js';
import { clockStandsFor } from './net-panel-feed.js';
import { rankedCheck } from './ranked-check.js';

/** What a decided match's result does and shows, with a world behind it or not. */
export interface RankedResultActions extends Omit<RankedResultDeps, 'watchReplay'> {
  /** Takes down the ranking window it opened, which must not outlive the screen. */
  close(): void;
}

/** Whether the relay's word on match `matchId` ends the game of this room: a player hears of a match left
 *  earlier too, whatever they play by then. */
export const endsThisMatch = ({ room, ranked }: Pick<RelayClientView, 'room' | 'ranked'>, matchId: string) =>
  ranked.decided?.matchId === matchId && (room === null || room.ranked !== undefined);

export function rankedResultActions(connection: NetworkConnection): RankedResultActions {
  const { client } = connection;
  let window: RankingWindow | null = null;
  let closed = false;
  const open = (which: (ranking: typeof import('../main-menu/ranked/index.js')) => RankingWindow): void => {
    void import('../main-menu/ranked/index.js').then((ranking) => {
      if (closed) return;
      window?.close();
      window = which(ranking);
    });
  };
  const now = (): number => performance.now();
  const checked = rankedCheck({ ask: (match) => new RankedApi(pageApi().client).match(match), now });
  // The room still stands, so a replay picked in a window would cost the player its rematch unasked.
  const host = { launch: null };
  return {
    nick: client.nick,
    session: () => checked(client.ranked),
    now,
    linkClosed: () => connection.linkState?.state === 'closed',
    chat: () => client.chat,
    say: (text) => client.say(text),
    rematch: {
      async ask() {
        const proof = await ticketFor(document.body, connection.url);
        if (!proof.ok) return proof.text;
        if (!closed) client.askRematch(proof.ticket);
        return null;
      },
      withdraw: () => client.withdrawRematch(),
    },
    openRanking: () => open((ranking) => ranking.openRanking(host)),
    openProfile: (account) => open((ranking) => ranking.openProfile(account, host)),
    openMatch: (match) => open((ranking) => ranking.openMatch(match, host)),
    close() {
      closed = true;
      window?.close();
      window = null;
    },
  };
}

export interface RankedMatchPlay extends RankedMatchSource {
  close(): void;
}

/** `leaveFor` leaves the room for the entry a search names. */
export function rankedMatchSource(
  connection: NetworkConnection,
  leaveFor: (search: string) => void,
): RankedMatchPlay {
  const { client } = connection;
  return {
    ...rankedResultActions(connection),
    clock: () => client.clockState,
    clockHeld: () => clockStandsFor(client.waitingFor),
    slowNick: () => client.waitingFor.find(({ reason }) => reason === 'slow')?.nick ?? null,
    loads: (nick) =>
      client.waitingFor.some(
        (waited) => waited.nick === nick && (waited.reason === 'loading' || waited.reason === 'resync'),
      ),
    behindTicks: () => client.bufferedTicks,
    speed: client.room?.settings.speed ?? 1,
    resume: () => client.setPaused(false),
    resign: () => client.resign(),
    claimWin: () => client.claimWin(),
    keepWaiting: () => client.keepWaiting(),
    playReplay: (mapId) => leaveFor(replaySearch(mapId)),
  };
}
