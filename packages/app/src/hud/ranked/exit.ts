import { rankedBonus } from '@open-northland/data';
import { formatMessage, messages } from '@open-northland/i18n';
import type { AccountStanding } from '@open-northland/net-protocol';
import type { MatchSession } from './session.js';
import { isolated, signedPoints } from './words.js';

/** What giving the match up now comes to. */
export type RankedExit =
  /** `points` is the change of the player's points, null where nobody told it. */
  | { readonly kind: 'loses'; readonly points: number | null }
  /** The opponent is away, and still in time to come back and win. */
  | { readonly kind: 'away'; readonly nick: string; readonly points: number | null }
  | { readonly kind: 'safe'; readonly nick: string };

export function rankedExit(
  { room, self, opponent, absence: told }: MatchSession,
  slowNick: string | null = null,
): RankedExit {
  // An opponent on a slow computer is there, and wins at once.
  const absence = slowNick !== null && slowNick === opponent?.nick ? null : told;
  if (absence?.claimable === true && opponent !== null) return { kind: 'safe', nick: opponent.nick };
  const stakes = self === null ? undefined : room?.stakes?.[self.account];
  const points = stakes === undefined || self === null ? null : bonusOfNext(self) - stakes.loss;
  return absence !== null && opponent !== null
    ? { kind: 'away', nick: opponent.nick, points }
    : { kind: 'loses', points };
}

/** What the player's next game of the season adds whatever its result. */
export const bonusOfNext = ({ games }: Pick<AccountStanding, 'games'>): number =>
  rankedBonus(games + 1) - rankedBonus(games);

/** The question before leaving, and whether its answer gives the match away. */
export function exitQuestion(exit: RankedExit): { readonly message: string; readonly confirm: string } {
  const copy = messages().rankedGame.exit;
  switch (exit.kind) {
    case 'safe':
      return { message: formatMessage(copy.safe, { nick: isolated(exit.nick) }), confirm: copy.leave };
    case 'away': {
      const nick = isolated(exit.nick);
      const message =
        exit.points === null
          ? formatMessage(copy.awayPlain, { nick })
          : formatMessage(copy.away, { nick, points: signedPoints(exit.points) });
      return { message, confirm: copy.leave };
    }
    case 'loses': {
      const message =
        exit.points === null
          ? copy.losesPlain
          : formatMessage(copy.loses, { points: signedPoints(exit.points) });
      return { message, confirm: copy.lose };
    }
  }
}
