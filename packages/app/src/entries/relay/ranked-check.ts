import type { ApiResult } from '@open-northland/client-shell/api/client';
import type { RankedMatch, RankedMatchAnswer } from '@open-northland/data';
import type { MatchSession } from '../../hud/ranked/model.js';

/** How often the server is asked what the check came to; its answers are ten seconds old at most. */
export const CHECK_EVERY_MS = 10_000;

export interface RankedCheckDeps {
  readonly ask: (match: string) => Promise<ApiResult<RankedMatchAnswer>>;
  readonly now: () => number;
}

/** The session as it reads once the server settled a match that was to be checked, or named the player who
 *  left one at the start. The relay hands a match over and hears no more of it, so the server is asked while
 *  its result is on screen. */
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
    // The server knows who left once it took the match, which `unrated` says.
    const leftEarly = decided.reason === 'aborted' && result?.state === 'unrated';
    if (decided.reason !== 'review' && result?.state !== 'review' && !leftEarly) return told;
    if (settled?.id !== decided.matchId) {
      learn(decided.matchId);
      return told;
    }
    // A change makes a new object, and the same one says that there is none.
    if (last?.told !== told) last = { told, read: { ...told, ...settledWords(told, settled) } };
    return last.read;
  };
}

const isSettled = ({ state }: RankedMatch): boolean =>
  state === 'settled' || state === 'noResult' || state === 'aborted';

/** What the relay would have said of the match, had it known. */
function settledWords(
  { reveal, room }: MatchSession,
  { id, state, winner, ending, leftBy, players }: RankedMatch,
): Pick<MatchSession, 'decided' | 'result'> {
  const nickOf = (account: string): string => {
    const player = players.find((entry) => entry.id === account);
    const seated = reveal?.players.find((entry) => entry.seat === player?.seat);
    const inRoom = room?.players.find((entry) => entry.account === account);
    return seated?.nick ?? inRoom?.nick ?? player?.name ?? '';
  };
  const unrated = { matchId: id, state: 'unrated' } as const;
  if (state === 'aborted') {
    const left = leftBy === null ? {} : { leftBy: nickOf(leftBy) };
    return { decided: { matchId: id, winner: null, reason: 'aborted', ...left }, result: unrated };
  }
  if (state !== 'settled' || winner === null)
    return { decided: { matchId: id, winner: null, reason: openEnding(ending) }, result: unrated };
  const changes = players.flatMap(({ id: account, before, after }) =>
    before === null || after === null
      ? []
      : [{ account, nick: nickOf(account), before, after, place: null, placeBefore: null }],
  );
  // With an ending this game cannot name the match says only who won, as one a server broke off does.
  const reason = ending === undefined ? 'server' : (ending ?? 'differed');
  return {
    decided: { matchId: id, winner: nickOf(winner), reason },
    result: { matchId: id, state: 'rated', changes },
  };
}

/** The cause of a match nobody won; any but the two that have their own words says just that. */
const openEnding = (ending: RankedMatch['ending']): 'server' | 'absent' | 'defeat' =>
  ending === 'server' || ending === 'absent' ? ending : 'defeat';
