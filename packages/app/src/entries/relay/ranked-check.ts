import type { ApiResult } from '@open-northland/client-shell/api/client';
import type { RankedMatch, RankedMatchAnswer } from '@open-northland/data';
import type { MatchSession } from '../../hud/ranked/session.js';

/** How often the server is asked what the check came to; its answers are ten seconds old at most. */
export const CHECK_EVERY_MS = 10_000;

export interface RankedCheckDeps {
  readonly ask: (match: string) => Promise<ApiResult<RankedMatchAnswer>>;
  readonly now: () => number;
}

/** The session as it reads once the server settled a match that was to be checked. The relay hands a match
 *  over and hears no more of it, so the server is asked while its result is on screen. */
export function rankedCheck({ ask, now }: RankedCheckDeps): (session: MatchSession) => MatchSession {
  let settled: RankedMatch | null = null;
  let askedAt = Number.NEGATIVE_INFINITY;
  let last: { readonly told: MatchSession; readonly read: MatchSession } | null = null;

  const learn = (match: string): void => {
    if (now() - askedAt < CHECK_EVERY_MS) return;
    askedAt = now();
    void ask(match).then((answer) => {
      if (answer.ok && answer.value.match.id === match && isSettled(answer.value.match))
        settled = answer.value.match;
    });
  };

  return (told) => {
    const { decided, result } = told;
    if (decided === null) return told;
    if (decided.reason !== 'review' && result?.state !== 'review') return told;
    if (settled?.id !== decided.matchId) {
      learn(decided.matchId);
      return told;
    }
    // A change makes a new object, and the same one says that there is none.
    if (last?.told !== told) last = { told, read: { ...told, ...settledWords(told, settled) } };
    return last.read;
  };
}

const isSettled = ({ state }: RankedMatch): boolean => state !== 'running' && state !== 'review';

/** What the relay would have said of the match, had it known. */
function settledWords(
  { reveal, room }: MatchSession,
  match: RankedMatch,
): Pick<MatchSession, 'decided' | 'result'> {
  const { id, state, winner, ending, players } = match;
  const nickOf = (account: string): string => {
    const player = players.find((entry) => entry.id === account);
    const seated = reveal?.players.find((entry) => entry.seat === player?.seat);
    const inRoom = room?.players.find((entry) => entry.account === account);
    return seated?.nick ?? inRoom?.nick ?? player?.name ?? '';
  };
  const unrated = { matchId: id, state: 'unrated' } as const;
  if (state !== 'settled' || winner === null)
    return { decided: { matchId: id, winner: null, reason: openEnding(match) }, result: unrated };
  const changes = players.flatMap(({ id: account, before, after, bonus }) =>
    before === null || after === null || bonus === null
      ? []
      : [{ account, nick: nickOf(account), before, after, bonus, place: null, placeBefore: null }],
  );
  // With an ending this game cannot name the match says only who won, as one a server broke off does.
  const reason = ending === undefined ? 'server' : (ending ?? 'differed');
  return {
    decided: { matchId: id, winner: nickOf(winner), reason },
    result: { matchId: id, state: 'rated', changes },
  };
}

/** The cause of a match nobody won; any without words of its own says just that. */
function openEnding({ state, ending }: RankedMatch): NonNullable<MatchSession['decided']>['reason'] {
  if (state === 'aborted' || state === 'voided') return state;
  return ending === 'server' || ending === 'absent' ? ending : 'defeat';
}
