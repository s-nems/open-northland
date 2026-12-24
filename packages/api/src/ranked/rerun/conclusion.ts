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
const BREAKS_OFF = 'where the recording breaks off';

/**
 * Weighs the re-run against what the recording and the relay say. The commands are the players' and the
 * world is the game's own, so an end this world reached decides, whoever claimed another. A player who gave
 * up or stayed away ended the match outside the world: there the relay's word holds, as long as this world
 * ran to that tick and the match was still open on it. When it broke off because the games did not agree, the
 * one that was not in this world loses, if it is only one. That a game differed for a while decides nothing.
 * A player who may have been sent a false copy of the world, or none, loses to nobody here: a cheat does that,
 * and a cheat can also pretend it was done to him.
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
  const misled = standings.filter(({ misledAt }) => misledAt !== null);
  if (ending !== null) return endedHere(match, ending, misled);

  const open = `the match was still open on tick ${tick}`;
  const { winner, ending: said } = match;
  if (said !== null && WALKOVERS.includes(said)) {
    if (winner === null) return doubt(open);
    // The world may have ended between the last line and the walkover.
    if (footer === null && (match.tick === null || tick < match.tick)) return doubt(`${open}, ${BREAKS_OFF}`);
    const note = `${open}, when the relay ended it: ${said}`;
    if (overFalseWorld(match, winner, standings) || shutOut(match, winner, run)) return doubt(note);
    return { verdict: { state: 'settled', winner, ending: said }, note };
  }
  if (footer === null) return doubt(`${open}, ${BREAKS_OFF}`);
  const other = stray === undefined ? undefined : match.players.find(({ seat }) => seat !== stray.seat);
  if (stray === undefined || other === undefined || misled.length > 0) return doubt(open);
  if (keptItsWorld(standings, other.seat, stray)) return doubt(open);
  return {
    verdict: { state: 'settled', winner: other.account, ending: null },
    note: `${open}, and it broke off because of seat ${stray.seat}`,
  };
}

/** The end this world reached, unless a player who did not win may have gone on in another one before it. */
function endedHere(
  match: Match,
  { tick, winner, cause }: NonNullable<PlayedAgain['ending']>,
  misled: readonly SeatStanding[],
): Conclusion {
  const end = `${winner === null ? 'nobody' : `seat ${winner}`} won by ${cause} on tick ${tick}`;
  if (misled.some(({ seat, misledAt }) => seat !== winner && misledAt !== null && misledAt < tick)) {
    return { verdict: null, note: `${end}, in this world alone` };
  }
  if (winner === null) return { verdict: { state: 'noResult', ending: cause }, note: end };
  const account = accountOf(match, winner);
  if (account === undefined) return { verdict: null, note: `${end}, which is no player's` };
  return { verdict: { state: 'settled', winner: account, ending: cause }, note: end };
}

/** Whether the loser may have given up on a world that was not the match's, or on waiting for its end: it
 *  may have been sent a false copy, or it was right and the winner was not. */
function overFalseWorld(match: Match, winner: string, standings: readonly SeatStanding[]): boolean {
  const won = standings.find(({ seat }) => accountOf(match, seat) === winner);
  const lost = standings.find((standing) => standing !== won);
  if (won === undefined || lost === undefined) return false;
  return (
    lost.misledAt !== null || (lost.astraySince === null && (won.astraySince ?? won.differedOn) !== null)
  );
}

/** Whether the winner may have kept the loser from coming back: he sent no copy of his world while the match
 *  stood on its last tick, or one that the loser, never wrong before, did not go on from. */
function shutOut(match: Match, winner: string, { tick, standings }: PlayedAgain): boolean {
  return standings.some((standing) => {
    const { seat, astraySince, unusedCopy, fault } = standing;
    if (accountOf(match, seat) !== winner) return unusedCopy !== null && astraySince === null;
    return fault?.what === 'worldWithheld' && fault.tick >= tick;
  });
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

function remarksOn({
  seat,
  wrong,
  astraySince,
  misledAt,
  differedOn,
  unusedCopy,
  fault,
}: SeatStanding): readonly string[] {
  const remarks: string[] = [];
  if (astraySince !== null) remarks.push(`seat ${seat} was not in this world from tick ${astraySince} on`);
  else if (wrong > 0 && misledAt === null) {
    remarks.push(`seat ${seat} differed from this world ${wrong} times and came back`);
  }
  if (misledAt !== null) {
    const went = `seat ${seat} went on in the other one's copy`;
    remarks.push(
      differedOn === null
        ? `${went} from tick ${misledAt}, which was not this world`
        : `${went} of tick ${misledAt} and differed from this world on tick ${differedOn}: the copy was false, or seat ${seat} is`,
    );
  }
  if (unusedCopy !== null && fault?.what !== 'worldUnused') {
    remarks.push(`seat ${seat} never went on from the other one's copy of tick ${unusedCopy}`);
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
