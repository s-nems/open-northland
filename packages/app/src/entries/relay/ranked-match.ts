import type { RelayClientMirror } from '@open-northland/world/session/worker/net-worker-client';
import type { RankedResultDeps } from '../../hud/dom/ranked/result.js';
import type { RankedMatchSource } from '../../view/net/ranked/index.js';
import { ticketFor } from '../main-menu/network/ranked/ticket.js';
import type { RankingWindow } from '../main-menu/ranked/index.js';
import { replaySearch } from '../main-menu/saves/replay-play.js';

/** What a decided match's result does and shows, with a world behind it or not. */
export interface RankedResultActions extends Omit<RankedResultDeps, 'watchReplay'> {
  /** Takes down the ranking window it opened, which must not outlive the screen. */
  close(): void;
}

export function rankedResultActions(client: RelayClientMirror): RankedResultActions {
  let window: RankingWindow | null = null;
  let closed = false;
  const open = (which: (ranking: typeof import('../main-menu/ranked/index.js')) => RankingWindow): void => {
    void import('../main-menu/ranked/index.js').then((ranking) => {
      if (closed) return;
      window?.close();
      window = which(ranking);
    });
  };
  // The room still stands, so a replay picked in a window would cost the player its rematch unasked.
  const host = { launch: null };
  return {
    nick: client.nick,
    session: () => client.ranked,
    now: () => performance.now(),
    chat: () => client.chat,
    say: (text) => client.say(text),
    rematch: {
      async ask() {
        const proof = await ticketFor(document.body, client.officialRelay);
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
  client: RelayClientMirror,
  leaveFor: (search: string) => void,
): RankedMatchPlay {
  return {
    ...rankedResultActions(client),
    clock: () => client.clockState,
    behindTicks: () => client.bufferedTicks,
    speed: client.room?.settings.speed ?? 1,
    resume: () => client.setPaused(false),
    resign: () => client.resign(),
    claimWin: () => client.claimWin(),
    keepWaiting: () => client.keepWaiting(),
    playReplay: (mapId) => leaveFor(replaySearch(mapId)),
  };
}
