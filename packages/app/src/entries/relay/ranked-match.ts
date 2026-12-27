import { pageApi } from '@open-northland/client-shell/api/page';
import { RankedApi } from '@open-northland/client-shell/api/ranked';
import type { RelayClientView } from '@open-northland/net-client';
import { diag } from '@open-northland/platform/log';
import type { RankedResultDeps } from '../../hud/dom/ranked/result.js';
import type { NetworkConnection } from '../../net/connection.js';
import type { RankedMatchSource } from '../../view/net/ranked/index.js';
import { pendingReplaySearch } from '../../view/runtime/save-load/pending-store.js';
import type { ReportDialog } from '../main-menu/ranking/matches/report-dialog.js';
import { clockStandsFor, waitsForWorldOf } from './net-panel-feed.js';
import { rankedCheck } from './ranked-check.js';

/** What a decided match's result does and shows, with a world behind it or not. */
export interface RankedResultActions extends Omit<RankedResultDeps, 'watchReplay' | 'colourOf'> {
  /** Takes down the report it opened, which must not outlive the screen. */
  close(): void;
}

/** Whether the relay's word on match `matchId` ends the game of this room: a player hears of a match left
 *  earlier too, whatever they play by then. */
export const endsThisMatch = ({ room, ranked }: Pick<RelayClientView, 'room' | 'ranked'>, matchId: string) =>
  ranked.decided?.matchId === matchId && (room === null || room.ranked !== undefined);

export function rankedResultActions(connection: NetworkConnection): RankedResultActions {
  const { client } = connection;
  let reporting: { readonly match: string; readonly dialog: ReportDialog } | null = null;
  let closed = false;
  const api = () => new RankedApi(pageApi().client);
  const checked = rankedCheck({ ask: (match) => api().match(match), now: () => performance.now() });
  // Asked as the match begins: a later season may have begun by its end.
  let season: string | null = null;
  void api()
    .config()
    .then((answer) => {
      if (answer.ok) season = answer.value.season?.name ?? null;
    });
  return {
    nick: client.nick,
    session: () => checked(client.ranked),
    linkClosed: () => connection.linkState?.state === 'closed',
    speed: client.room?.settings.speed ?? null,
    season: () => season,
    report(match, player, sent) {
      void import('../main-menu/ranking/matches/report-dialog.js').then(
        ({ reportDialog }) => {
          if (closed) return;
          if (reporting?.match !== match)
            reporting = { match, dialog: reportDialog(api(), match, [player], sent) };
          reporting.dialog.open();
        },
        (error: unknown) => diag.warn('net', 'the report did not open', { error: String(error) }),
      );
    },
    close() {
      closed = true;
      reporting?.dialog.close();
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
  const actions = rankedResultActions(connection);
  return {
    ...actions,
    now: () => performance.now(),
    clock: () => client.clockState,
    clockHeld: () => clockStandsFor(client.waitingFor),
    slowNick: () => client.waitingFor.find(({ reason }) => reason === 'slow')?.nick ?? null,
    loads: (nick) => waitsForWorldOf(client.waitingFor, nick),
    behindTicks: () => client.bufferedTicks,
    speed: actions.speed ?? 1,
    resume: () => client.setPaused(false),
    resign: () => client.resign(),
    claimWin: () => client.claimWin(),
    keepWaiting: () => client.keepWaiting(),
    playReplay: (mapId) => leaveFor(pendingReplaySearch(mapId, 'multiplayer')),
  };
}
