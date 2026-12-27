import { formatMessage, messages } from '@open-northland/i18n';
import type { MatchSession } from './session.js';
import { isolated } from './words.js';

/** A player of the result, own row first. */
export interface RankedResultRow {
  readonly nick: string;
  readonly account: string;
  readonly self: boolean;
  /** What the start revealed of the player; null where this client never heard it. */
  readonly seat: number | null;
  readonly nation: number | null;
  /** Before the match. */
  readonly before: { readonly points: number; readonly place: number | null };
  /** Once the points are counted. */
  readonly after: {
    readonly points: number;
    readonly place: number | null;
    /** What of the change came whatever the result. */
    readonly bonus: number;
  } | null;
}

/** How a decided match reads: `noResult` ended without one, `checking` waits for the recording's check. */
export type RankedVerdict = 'won' | 'lost' | 'noResult' | 'checking';

export interface RankedResultModel {
  readonly matchId: string;
  readonly verdict: RankedVerdict;
  /** Who won and why. */
  readonly sentence: string;
  readonly rows: readonly RankedResultRow[];
  /** What becomes of the points while they are not counted; null once they are. */
  readonly note: string | null;
}

/** The decided match; null while none is, or it is another's than the reveal's. `linkClosed`: the relay, which
 *  tells what became of the points, is gone for good. */
export function rankedResult(
  session: MatchSession,
  nick: string,
  linkClosed = false,
): RankedResultModel | null {
  const { decided, result } = session;
  if (decided === null) return null;
  const copy = messages().rankedGame.result;
  const verdict = verdictOf(session, nick);
  const changes = result?.state === 'rated' ? (result.changes ?? []) : [];
  const players = session.room?.players ?? [];
  const row = (who: string): RankedResultRow | null => {
    const change = changes.find((entry) => entry.nick === who);
    const player = players.find((entry) => entry.nick === who);
    const seated = session.reveal?.players.find((entry) => entry.nick === who);
    const known = {
      nick: who,
      self: who === nick,
      seat: seated?.seat ?? null,
      nation: seated?.nation ?? null,
    };
    if (change !== undefined)
      return {
        ...known,
        account: change.account,
        before: { points: change.before, place: change.placeBefore },
        after: { points: change.after, place: change.place, bonus: change.bonus },
      };
    return player === undefined
      ? null
      : {
          ...known,
          account: player.account,
          before: { points: player.rating, place: null },
          after: null,
        };
  };
  const nicks = session.reveal?.players.map((player) => player.nick) ?? players.map((player) => player.nick);
  const rows = [...nicks]
    .sort((a, b) => Number(b === nick) - Number(a === nick))
    .flatMap((who) => row(who) ?? []);
  const note =
    // The sentence of a match the relay left to the check says as much itself.
    changes.length > 0 || decided.reason === 'review'
      ? null
      : verdict === 'checking'
        ? copy.review
        : verdict === 'noResult' || result?.state === 'unrated'
          ? copy.unrated
          : linkClosed
            ? copy.later
            : result?.state === 'pending'
              ? copy.pending
              : copy.counting;
  return { matchId: decided.matchId, verdict, sentence: endingSentence(session), rows, note };
}

function verdictOf({ decided, result }: MatchSession, nick: string): RankedVerdict {
  if (decided?.reason === 'review' || result?.state === 'review') return 'checking';
  if (decided === null || decided.winner === null) return 'noResult';
  return decided.winner === nick ? 'won' : 'lost';
}

/** How the match ended for a seat of it; null while it is open, without a result or being checked. */
export function rankedOutcome(session: MatchSession, seat: number): 'victory' | 'defeat' | null {
  const player = session.reveal?.players.find((entry) => entry.seat === seat);
  const verdict = player === undefined ? null : verdictOf(session, player.nick);
  return verdict === 'won' ? 'victory' : verdict === 'lost' ? 'defeat' : null;
}

/** Who won and why, in the words of the match's page in the ranking. */
function endingSentence({ decided, reveal, room }: MatchSession): string {
  const { said } = messages().ranking.match;
  if (decided === null) return '';
  const { winner, reason } = decided;
  if (reason === 'review') return said.review;
  if (winner === null) {
    if (reason === 'server') return said.serverStopped;
    if (reason === 'absent') return said.bothAbsent;
    return reason === 'aborted' || reason === 'voided' ? said[reason] : said.nobody;
  }
  const loser = (reveal?.players ?? room?.players ?? []).find((player) => player.nick !== winner)?.nick ?? '';
  const template = reason === 'server' || reason === 'aborted' ? said.won : said[reason];
  return formatMessage(template, { winner: isolated(winner), loser: isolated(loser) });
}
