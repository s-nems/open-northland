import type { ApiResult } from '@open-northland/client-shell/api/client';
import type { RankedMatchAnswer } from '@open-northland/data';
import type { ReplayedMatch } from '../../view/runtime/match/replayed.js';

/** The end of the recording waits this long for the accounts server. */
export const ANSWER_WAIT_MS = 3000;

async function askServer(id: string): Promise<ApiResult<RankedMatchAnswer>> {
  const [{ pageApi }, { RankedApi }] = await Promise.all([
    import('@open-northland/client-shell/api/page'),
    import('@open-northland/client-shell/api/ranked'),
  ]);
  return new RankedApi(pageApi().client).match(id);
}

/** The ranked match `id`, in the words of its page in the ranking. `speed` is its recording's own. */
export function replayedMatch(id: string, speed: number, ask: typeof askServer = askServer): ReplayedMatch {
  const told: ReplayedMatch['ending'] = async () => {
    const [{ endingInFull }, answer] = await Promise.all([
      import('../main-menu/ranked/matches/words.js'),
      ask(id),
    ]);
    // A match the server still takes for running was watched before its result got there.
    if (!answer.ok || answer.value.match.state === 'running') return null;
    const { match } = answer.value;
    const { winner, players, state } = match;
    return {
      sentence: endingInFull(match),
      outcomeOf(seat) {
        if (state !== 'settled' || winner === null) return 'undecided';
        return players.find((player) => player.id === winner)?.seat === seat ? 'victory' : 'defeat';
      },
    };
  };
  return {
    id,
    speed,
    ending: () =>
      Promise.race([
        told().catch(() => null),
        new Promise<null>((resolve) => setTimeout(resolve, ANSWER_WAIT_MS, null)),
      ]),
  };
}
