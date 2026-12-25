import { playerSwatchHex } from '@open-northland/content/catalog/roster';
import { formatMessage, formatNumber, messages, tribeName } from '@open-northland/i18n';
import type { RelayClientView } from '@open-northland/net-client';
import type { ServerMessage } from '@open-northland/net-protocol';
import { type BannerContent, holdBanner, type RankedBannerActions } from '../../hud/dom/ranked/banner.js';
import {
  mountStartCard,
  type StartCard,
  type StartCardContent,
  type StartCardPlayer,
} from '../../hud/dom/ranked/start-card.js';
import { countdownOwed, rankedHold, secondsUntil } from '../../hud/ranked/model.js';
import type { StartRoster, StartRosterRow } from '../../view/net/start-roster.js';
import { waitsForWorldOf } from './net-panel-feed.js';

/** How often the times on the card are read again. */
const REDRAW_MS = 100;

type RankedClient = Pick<RelayClientView, 'room' | 'ranked' | 'waitingFor' | 'claimWin' | 'keepWaiting'>;

/** The opening of a ranked match: its card stands over the loading screen in the roster's place, then over
 *  the world until the countdown runs out. */
export interface RankedStart {
  /** The loading part, which the start's wait drives. */
  readonly roster: StartRoster;
  /** How the map is won, once its script stands. */
  setGoal(goal: string): void;
  /** Every relay message, after the client applied it. */
  observe(message: ServerMessage): void;
  dispose(): void;
}

export function createRankedStart(
  client: RankedClient,
  mapName: string,
  now: () => number = () => performance.now(),
  card: StartCard = mountStartCard(),
): RankedStart {
  let rows: readonly StartRosterRow[] | null = [];
  let goal: string | null = null;
  let timer: ReturnType<typeof setInterval> | null = null;

  const players = (): readonly StartCardPlayer[] => {
    const { reveal, room } = client.ranked;
    const copy = messages();
    return (reveal?.players ?? []).map(({ nick, seat, nation }): StartCardPlayer => {
      const row = rows?.find((entry) => entry.nick === nick);
      const rating = room?.players.find((player) => player.nick === nick)?.rating;
      const color = client.room?.seats.find((entry) => entry.player === seat)?.color;
      const { startRoster } = copy.net;
      return {
        nick,
        nation: tribeName(nation),
        points:
          rating === undefined
            ? null
            : formatMessage(copy.rankedGame.start.points, { points: formatNumber(rating, 0, 0, false) }),
        color: color === undefined ? 'transparent' : playerSwatchHex(color),
        status:
          row === undefined
            ? // Past the loading only a player the start waits for is worth a word.
              client.waitingFor.some((waited) => waited.nick === nick)
              ? startRoster.away
              : null
            : row.state === 'loading' && row.progress !== null
              ? `${row.progress}%`
              : startRoster[row.state],
      };
    });
  };
  const nothing = (): void => undefined;
  const actions: RankedBannerActions = {
    takeWin: () => client.claimWin(),
    keepWaiting: () => client.keepWaiting(),
    // No start is paused, and none has a result to show.
    resume: nothing,
    showResult: nothing,
  };
  const holdOf = (): BannerContent | null => {
    const hold = rankedHold(client.ranked, null, now(), {
      loads: (nick) => waitsForWorldOf(client.waitingFor, nick),
    });
    return hold === null ? null : holdBanner(hold, actions);
  };
  const content = (seconds: number | null, hold: BannerContent | null = null): StartCardContent => ({
    kicker:
      client.ranked.room?.choice.kind === 'random'
        ? messages().rankedGame.start.drawnMap
        : messages().ranking.columns.map,
    map: mapName,
    players: players(),
    goal,
    seconds,
    hold,
  });
  const stopTicking = (): void => {
    if (timer !== null) clearInterval(timer);
    timer = null;
  };
  const draw = (): void => {
    const { countdown } = client.ranked;
    if (countdown?.cause === 'start' && countdown.endsAt > now()) {
      card.show(content(secondsUntil(countdown.endsAt, now())));
      timer ??= setInterval(draw, REDRAW_MS);
      return;
    }
    // A player who drops out of the countdown stops it, and the card waits with the other.
    const waits = rows !== null || countdownOwed(client.ranked, now()) === 'start';
    const hold = waits ? holdOf() : null;
    if (hold === null) stopTicking();
    else timer ??= setInterval(draw, REDRAW_MS);
    card.show(waits ? content(null, hold) : null);
  };

  return {
    roster: {
      update(next) {
        rows = next;
        draw();
      },
      dispose() {
        rows = null;
        draw();
      },
    },
    setGoal(next) {
      goal = next;
      draw();
    },
    observe: draw,
    dispose() {
      stopTicking();
      card.dispose();
    },
  };
}
