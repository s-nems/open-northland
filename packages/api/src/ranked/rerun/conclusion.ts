import type { Match, Verdict } from '../matches.js';
import type { PlayedAgain, SeatStanding } from './report.js';

/** What a finished re-run says of its match. */
export interface Conclusion {
  /** Null when it cannot vouch for any end. */
  readonly verdict: Extract<Verdict, { state: 'settled' | 'noResult' }> | null;
  /** What was seen, for the operator. It names players by seat, as it outlives a deleted account. */
  readonly note: string;
}

/** The ends the players' worlds have no part in. */
const WALKOVERS: readonly string[] = ['resigned', 'left', 'absent'];

/**
 * Weighs the re-run against what the recording and the relay say. The commands are the players' and the
 * world is the game's own, so an end this world reached decides, whoever claimed another. A player who gave
 * up or stayed away ended the match outside the world: there the relay's word holds, as long as this world
 * ran to that tick and the match was still open on it. When it broke off because the games did not agree, the
 * one that was not in this world loses, if it is only one. That a game differed for a while decides nothing.
 */
export function conclusionOf(match: Match, run: PlayedAgain): Conclusion {
  const { verdict, note } = weighed(match, run);
  return { verdict, note: [note, ...run.standings.flatMap(remarksOn), ...strangeOrders(run)].join('; ') };
}

function weighed(match: Match, run: PlayedAgain): Conclusion {
  const { tick, hash, ending, failure, footer, standings } = run;
  const doubt = (note: string): Conclusion => ({ verdict: null, note });
  if (failure !== null) return doubt(`the world broke on tick ${tick + 1}: ${failure}`);
  if (footer !== null && match.tick !== null && footer.tick !== match.tick) {
    return doubt(`the recording ends on tick ${footer.tick}, the relay's result on tick ${match.tick}`);
  }
  const reported = footer?.hash ?? null;
  // Where the players' last word is this world, nothing that came before it matters.
  const astray = reported === hash ? [] : standings.filter(({ astraySince }) => astraySince !== null);
  if (astray.length > 1) return doubt(`neither player's game was in this world on tick ${tick}`);
  const [stray] = astray;
  if (reported !== null && reported !== hash && stray === undefined) {
    return doubt(`on tick ${tick} the world is not the one the players reported`);
  }
  const misled = stray === undefined ? undefined : standings.find(({ misledAt }) => misledAt !== null);
  if (ending !== null) return endedHere(match, ending, misled?.misledAt ?? null);

  const open = `the match was still open on tick ${tick}`;
  const { winner, ending: said } = match;
  if (said !== null && WALKOVERS.includes(said)) {
    if (winner === null) return doubt(open);
    const note = `${open}, when the relay ended it: ${said}`;
    // The other one may have given up on a world that was not the match's, or on waiting for its end.
    if (stray !== undefined && accountOf(match, stray.seat) === winner) return doubt(note);
    return { verdict: { state: 'settled', winner, ending: said }, note };
  }
  if (footer === null) return doubt(`${open}, where the recording breaks off`);
  const other = stray === undefined ? undefined : match.players.find(({ seat }) => seat !== stray.seat);
  if (stray === undefined || other === undefined || misled !== undefined) return doubt(open);
  if (keptItsWorld(standings, other.seat, stray)) return doubt(open);
  return {
    verdict: { state: 'settled', winner: other.account, ending: null },
    note: `${open}, and it broke off because of seat ${stray.seat}`,
  };
}

/** The end this world reached, unless the players had gone on in another one before it. */
function endedHere(
  match: Match,
  { tick, winner, cause }: NonNullable<PlayedAgain['ending']>,
  misledAt: number | null,
): Conclusion {
  const end = `${winner === null ? 'nobody' : `seat ${winner}`} won by ${cause} on tick ${tick}`;
  if (misledAt !== null && misledAt < tick) return { verdict: null, note: `${end}, in this world alone` };
  if (winner === null) return { verdict: { state: 'noResult', ending: cause }, note: end };
  const account = accountOf(match, winner);
  if (account === undefined) return { verdict: null, note: `${end}, which is no player's` };
  return { verdict: { state: 'settled', winner: account, ending: cause }, note: end };
}

/** Whether the player did not send the copy the stray one needed to come back. */
function keptItsWorld(standings: readonly SeatStanding[], seat: number, stray: SeatStanding): boolean {
  const fault = standings.find((standing) => standing.seat === seat)?.fault ?? null;
  return fault?.what === 'worldWithheld' && fault.tick >= (stray.astraySince ?? 0);
}

const accountOf = ({ players }: Match, seat: number): string | undefined =>
  players.find((player) => player.seat === seat)?.account;

const FAULTS: Readonly<Record<NonNullable<SeatStanding['fault']>['what'], string>> = {
  reportRefuted: 'the other game contradicted the end seat {seat} reported on tick {tick}',
  reportWithheld: 'seat {seat} said nothing of the end reported on tick {tick}',
  worldWithheld: 'seat {seat} did not send the copy of its world asked for on tick {tick}',
  worldUnused: 'seat {seat} never went on from the copy it was sent of tick {tick}',
};

function remarksOn({ seat, wrong, astraySince, misledAt, fault }: SeatStanding): readonly string[] {
  const remarks: string[] = [];
  if (astraySince !== null) remarks.push(`seat ${seat} was not in this world from tick ${astraySince} on`);
  else if (wrong > 0) remarks.push(`seat ${seat} differed from this world ${wrong} times and came back`);
  if (misledAt !== null) {
    remarks.push(
      `seat ${seat} went on in the other one's copy from tick ${misledAt}, which was not this world`,
    );
  }
  if (fault !== null) {
    remarks.push(FAULTS[fault.what].replace('{seat}', `${seat}`).replace('{tick}', `${fault.tick}`));
  }
  return remarks;
}

function strangeOrders({ strange }: PlayedAgain): readonly string[] {
  if (strange === null) return [];
  const { count, seat, tick } = strange;
  const sender = seat === null ? 'the relay' : `seat ${seat}`;
  return [`${count} orders the game never sends, the first by ${sender} on tick ${tick}`];
}
