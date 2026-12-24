import type { Match, Verdict } from '../matches.js';
import type { PlayedAgain } from './report.js';

/** What a finished re-run says of its match. */
export interface Conclusion {
  /** Null when it cannot vouch for any end. */
  readonly verdict: Extract<Verdict, { state: 'settled' | 'noResult' }> | null;
  /** What was seen, for the operator. It names players by seat, as it outlives a deleted account. */
  readonly note: string;
}

/**
 * Weighs the re-run against what the recording and the relay say. The commands are the players' and the
 * world is the game's own, so an end this world reached decides, whoever claimed another. A player who gave
 * up or stayed away ended the match outside the world: there the relay's word holds, as long as this world
 * ran to that tick and the match was still open on it.
 */
export function conclusionOf(match: Match, run: PlayedAgain): Conclusion {
  const { verdict, note } = weighed(match, run);
  const { strange } = run;
  if (strange === null) return { verdict, note };
  const { count, seat, tick } = strange;
  const sender = seat === null ? 'the relay' : `seat ${seat}`;
  return {
    verdict,
    note: `${note}; ${count} orders the game never sends, the first by ${sender} on tick ${tick}`,
  };
}

function weighed(match: Match, run: PlayedAgain): Conclusion {
  const { tick, hash, ending, failure, footer } = run;
  const doubt = (note: string): Conclusion => ({ verdict: null, note });
  if (failure !== null) return doubt(`the world broke on tick ${tick + 1}: ${failure}`);
  if (footer !== null && match.tick !== null && footer.tick !== match.tick) {
    return doubt(`the recording ends on tick ${footer.tick}, the relay's result on tick ${match.tick}`);
  }
  if (footer !== null && footer.hash !== null && footer.hash !== hash) {
    return doubt(`on tick ${tick} the world is not the one the players reported`);
  }
  if (ending !== null) {
    const { winner, cause } = ending;
    if (winner === null) {
      return {
        verdict: { state: 'noResult', ending: cause },
        note: `nobody won, by ${cause} on tick ${ending.tick}`,
      };
    }
    const account = match.players.find(({ seat }) => seat === winner)?.account;
    if (account === undefined) return doubt(`seat ${winner} won, which is no player's`);
    return {
      verdict: { state: 'settled', winner: account, ending: cause },
      note: `seat ${winner} won by ${cause} on tick ${ending.tick}`,
    };
  }
  const open = `the match was still open on tick ${tick}`;
  const { winner, ending: said } = match;
  if (winner === null || said === null || !WALKOVERS.includes(said)) {
    return doubt(footer === null ? `${open}, where the recording breaks off` : open);
  }
  return {
    verdict: { state: 'settled', winner, ending: said },
    note: `${open}, when the relay ended it: ${said}`,
  };
}

/** The ends the players' worlds have no part in. */
const WALKOVERS: readonly string[] = ['resigned', 'left', 'absent'];
