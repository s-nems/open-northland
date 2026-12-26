import { RANKED_ENDINGS, type RankedEnding } from '@open-northland/data';
import type { OfficialOutcome, OfficialResultAnswer } from '@open-northland/net-protocol';
import type { Match, Verdict } from '../matches.js';
import { shownRating } from '../players.js';

/** What the relay's judge saw, as the ledger keeps it. */
export function verdictOf({ winner, reason, review }: OfficialOutcome): Verdict {
  if (reason === 'aborted') return { state: 'aborted' };
  const ending = RANKED_ENDINGS.find((known): known is RankedEnding => known === reason) ?? null;
  if (ending === null) return { state: 'review', winner, ending };
  // A game that stopped before its end has no winner to find by running it again.
  const cutShort = winner === null && (ending === 'server' || ending === 'absent');
  if (review && !cutShort) return { state: 'review', winner, ending };
  return winner === null ? { state: 'noResult', ending } : { state: 'settled', winner, ending };
}

/** What became of the match, for its relay to show the players. */
export function resultAnswerOf({ state, players }: Match): OfficialResultAnswer {
  if (state !== 'settled') return { state: state === 'review' ? 'review' : 'unrated', changes: [] };
  return {
    state: 'rated',
    changes: players.flatMap(({ account, change }) =>
      change === null
        ? []
        : [
            {
              account,
              before: shownRating(change.before),
              after: shownRating(change.after),
              bonus: change.bonus,
              place: change.placeAfter,
              placeBefore: change.placeBefore,
            },
          ],
    ),
  };
}
