import type { RankedEnding, RankedMatchState } from '@open-northland/data';
import type { Database } from '../db/database.js';
import { type CountedMatch, type RatingChange, rateSeason } from './season-table.js';
import type { Seasons } from './seasons.js';

/** A moment on a relay's clock, with what that clock showed when the relay sent it: the two clocks need
 *  not agree, and a message may have waited for hours. */
export interface RelayTime {
  readonly at: number;
  readonly sentAt: number;
}

export interface MatchSeat {
  readonly account: string;
  readonly seat: number;
  readonly nation: number;
}

export interface MatchStart {
  readonly id: string;
  readonly relay: string;
  readonly map: string;
  readonly players: readonly [MatchSeat, MatchSeat];
}

/** How a match ended, as somebody says it did. */
export type Verdict =
  /** `ending` is null for a match that broke off because the loser's game was not in its world. */
  | { readonly state: 'settled'; readonly winner: string; readonly ending: RankedEnding | null }
  /** Left in its first minutes, by `leftBy` when it was one of the two. */
  | { readonly state: 'aborted'; readonly leftBy: string | null }
  | { readonly state: 'noResult'; readonly ending: RankedEnding }
  /** The points wait for a re-run; `winner` is whom the relay saw win, if anybody. */
  | { readonly state: 'review'; readonly winner: string | null; readonly ending: RankedEnding | null };

/** Who says so: the relay that played the match, that relay's long silence, the match's re-run from the
 *  recording, or the operator. */
export type Voice = 'relay' | 'silence' | 'rerun' | 'operator';

/** The matches each may decide. The relay is heard once, and what an operator decided stays. */
const MAY_DECIDE: Readonly<Record<Voice, readonly RankedMatchState[]>> = {
  relay: ['running'],
  silence: ['running'],
  rerun: ['review'],
  operator: ['running', 'review', 'settled', 'aborted', 'noResult', 'voided'],
};

/** Whether the match ended by its relay's silence alone. Only then does an ended match lack its last tick
 *  and still wait for the relay's own word. */
function isGivenUp({ state, ending, tick }: Match): boolean {
  return state === 'noResult' && ending === 'server' && tick === null;
}

function mayDecide(voice: Voice, match: Match, verdict: Verdict): boolean {
  if (voice === 'relay' && isGivenUp(match)) return true;
  // Points once given are moved by the operator alone; a re-run may only find them right after all.
  if (voice === 'rerun' && counts(match) && !confirms(verdict, match)) return false;
  return MAY_DECIDE[voice].includes(match.state);
}

/** Whether the points of the match stand: it is settled, or was and is in review again. */
export function counts({ weight }: Pick<Match, 'weight'>): boolean {
  return weight !== null;
}

/** Whether `verdict` is the one the match was settled by. */
export function confirms(verdict: Verdict, { winner }: Pick<Match, 'winner'>): boolean {
  return verdict.state === 'settled' && verdict.winner === winner;
}

export interface Recording {
  readonly sha256: string;
  readonly bytes: number;
}

export interface ForgettableRecording {
  readonly id: string;
  readonly gone: ReadonlySet<string>;
}

export interface MatchPlayer extends MatchSeat {
  /** Null for a deleted account. */
  readonly name: string | null;
  readonly banned: boolean;
  /** What the match did to the player; null unless the match counts. */
  readonly change: RatingChange | null;
}

export interface Match {
  readonly id: string;
  readonly season: number;
  readonly state: RankedMatchState;
  readonly relay: string;
  readonly map: string;
  readonly startedAt: number;
  readonly endedAt: number | null;
  readonly winner: string | null;
  readonly ending: RankedEnding | null;
  readonly leftBy: string | null;
  readonly tick: number | null;
  /** The share of the points it counts for; null for a match that does not count, see {@link counts}. */
  readonly weight: number | null;
  readonly recording: Recording | null;
  readonly chatHidden: boolean;
  /** Both, the lower seat first. */
  readonly players: readonly MatchPlayer[];
}

export interface MatchFilter {
  readonly season?: number | undefined;
  readonly player?: string | undefined;
  readonly state?: RankedMatchState | undefined;
  readonly relay?: string | undefined;
}

/** One player's row beside the match's own. */
interface MatchRow extends Omit<Match, 'recording' | 'chatHidden' | 'players'>, MatchSeat {
  readonly sha256: string | null;
  readonly bytes: number | null;
  readonly chatHidden: number;
  readonly name: string | null;
  readonly banned: number;
  readonly before: number | null;
  readonly after: number | null;
  readonly placeBefore: number | null;
  readonly placeAfter: number | null;
}

/** The latest first. */
const LATEST = 'started_at DESC, id';

interface Condition {
  readonly sql: string;
  readonly values: readonly (string | number)[];
}

function conditionOf({ season, player, state, relay }: MatchFilter): Condition {
  const terms = [
    ...(season === undefined ? [] : [{ sql: 'season_id = ?', value: season }]),
    ...(state === undefined ? [] : [{ sql: 'state = ?', value: state }]),
    ...(relay === undefined ? [] : [{ sql: 'relay = ?', value: relay }]),
    ...(player === undefined
      ? []
      : [{ sql: 'id IN (SELECT match_id FROM match_players WHERE account_id = ?)', value: player }]),
  ];
  return {
    sql: ['TRUE', ...terms.map(({ sql }) => sql)].join(' AND '),
    values: terms.map(({ value }) => value),
  };
}

/**
 * The matches of every season and what they add up to. Each method takes a match id and does nothing the
 * second time, so a relay may repeat what got no answer. They return the match as it stands now, or null
 * for an id nobody started.
 */
export class Matches {
  constructor(
    private readonly database: Database,
    private readonly seasons: Seasons,
    /** Epoch milliseconds. */
    private readonly now: () => number,
  ) {}

  byId(id: string): Match | null {
    return this.read({ sql: 'id = ?', values: [id] }, 1, 0)[0] ?? null;
  }

  list(filter: MatchFilter, limit: number, offset = 0): Match[] {
    return this.read(conditionOf(filter), limit, offset);
  }

  count(filter: MatchFilter): number {
    const { sql, values } = conditionOf(filter);
    const counted = `SELECT count(*) AS total FROM matches WHERE ${sql}`;
    return this.database.get<{ total: number }>(counted, ...values)?.total ?? 0;
  }

  /** The match the account plays now, if any. */
  runningOf(account: string): Match | null {
    return this.list({ player: account, state: 'running' }, 1)[0] ?? null;
  }

  /** Enters a match whose clock runs, in the season that ran when it started. Null also when there was
   *  none. */
  start(match: MatchStart, startedAt: RelayTime): Match | null {
    return this.database.transaction(() => {
      const known = this.byId(match.id);
      if (known !== null) return known;
      const time = this.onOurClock(startedAt);
      const season = this.seasons.at(time);
      if (season === null) return null;
      this.database.run(
        `INSERT INTO matches (id, season_id, state, relay, map, started_at) VALUES (?, ?, 'running', ?, ?, ?)`,
        match.id,
        season.id,
        match.relay,
        match.map,
        time,
      );
      for (const { account, seat, nation } of match.players) {
        const sql = 'INSERT INTO match_players (match_id, account_id, seat, nation) VALUES (?, ?, ?, ?)';
        this.database.run(sql, match.id, account, seat, nation);
      }
      return this.byId(match.id);
    });
  }

  /** Notes the recording stored for the match. The first one stays. */
  attachRecording(id: string, { sha256, bytes }: Recording): Match | null {
    const sql =
      'UPDATE matches SET recording_sha256 = ?, recording_bytes = ? WHERE id = ? AND recording_sha256 IS NULL';
    this.database.run(sql, sha256, bytes, id);
    return this.byId(id);
  }

  /** Forgets the match's recording, whose file is gone. */
  forgetRecording(id: string): void {
    this.database.run('UPDATE matches SET recording_sha256 = NULL, recording_bytes = NULL WHERE id = ?', id);
  }

  /** The match that ended first of those whose recording nobody needs to decide it. */
  oldestSpareRecording(): string | null {
    const sql = `SELECT id FROM matches WHERE recording_sha256 IS NOT NULL AND state NOT IN ('running', 'review')
       ORDER BY ended_at, id LIMIT 1`;
    return this.database.get<{ id: string }>(sql)?.id ?? null;
  }

  /** A decided match whose recording still holds the words of an account deleted by `cutoff`, with the
   *  accounts that is so of; null when there is none. Those in `except` are passed over. */
  recordingToForget(cutoff: number, except: ReadonlySet<string>): ForgettableRecording | null {
    const rows = this.database.all<{ id: string }>(
      `SELECT matches.id AS id FROM matches JOIN match_players ON match_id = matches.id JOIN accounts ON accounts.id = account_id
       WHERE recording_sha256 IS NOT NULL AND state NOT IN ('running', 'review')
         AND deleted_at > recording_forgot_to AND deleted_at <= ? ORDER BY matches.id`,
      cutoff,
    );
    const id = rows.find((row) => !except.has(row.id))?.id;
    if (id === undefined) return null;
    const gone = this.database.all<{ account: string }>(
      `SELECT account_id AS account FROM match_players JOIN accounts ON accounts.id = account_id
       WHERE match_id = ? AND deleted_at <= ?`,
      id,
      cutoff,
    );
    return { id, gone: new Set(gone.map(({ account }) => account)) };
  }

  /** Notes that the recording was written anew without the accounts deleted by `cutoff`. */
  recordingForgot(id: string, { sha256, bytes }: Recording, cutoff: number): void {
    this.database.run(
      `UPDATE matches SET recording_sha256 = ?, recording_bytes = ?, recording_forgot_to = ?
       WHERE id = ? AND recording_sha256 IS NOT NULL`,
      sha256,
      bytes,
      cutoff,
      id,
    );
  }

  recordingTotals(): { readonly count: number; readonly bytes: number } {
    const sql = `SELECT count(*) AS count, coalesce(sum(recording_bytes), 0) AS bytes
       FROM matches WHERE recording_sha256 IS NOT NULL`;
    return this.database.get<{ count: number; bytes: number }>(sql) ?? { count: 0, bytes: 0 };
  }

  /** Ends the match by `verdict` if `voice` still may, and rates its season anew when points move.
   *  `endedAt` and `tick` count for the first verdict alone: a later one is about the same end. */
  decide(
    id: string,
    verdict: Verdict,
    voice: Voice,
    { endedAt, tick = null }: { readonly endedAt?: RelayTime; readonly tick?: number | null } = {},
  ): Match | null {
    const winner = 'winner' in verdict ? verdict.winner : null;
    const leftBy = 'leftBy' in verdict ? verdict.leftBy : null;
    const may = (match: Match): boolean => mayDecide(voice, match, verdict);
    return this.change(id, may, (match) => {
      for (const named of [winner, leftBy]) {
        if (named !== null && !match.players.some(({ account }) => account === named)) {
          throw new Error(`${named} did not play the match ${id}`);
        }
      }
      const time = endedAt === undefined ? this.now() : this.onOurClock(endedAt);
      const ended = isGivenUp(match) ? null : match.endedAt;
      this.database.run(
        'UPDATE matches SET state = ?, winner_id = ?, ending = ?, left_by = ?, ended_at = ?, tick = ? WHERE id = ?',
        verdict.state,
        winner,
        'ending' in verdict ? verdict.ending : null,
        leftBy,
        ended ?? Math.max(time, match.startedAt),
        match.tick ?? tick,
        id,
      );
    });
  }

  /** Puts a settled match back into review, because its re-run ended otherwise. Its points stay as they are
   *  until the operator decides, and what an operator decided stays. */
  dispute(id: string): Match | null {
    const sql =
      "UPDATE matches SET state = 'review' WHERE id = ? AND state = 'settled' AND ending IS NOT 'operator'";
    this.database.run(sql, id);
    return this.byId(id);
  }

  /** Takes the match back: it counts for nobody. How it had ended stays on record. */
  void(id: string): Match | null {
    return this.change(
      id,
      () => true,
      () => {
        const sql = "UPDATE matches SET state = 'voided', ended_at = coalesce(ended_at, ?) WHERE id = ?";
        this.database.run(sql, this.now(), id);
      },
    );
  }

  /** Keeps the match's chat out of its replay, or lets it back in. */
  hideChat(id: string, hidden: boolean): Match | null {
    this.database.run('UPDATE matches SET chat_hidden = ? WHERE id = ?', hidden ? 1 : 0, id);
    return this.byId(id);
  }

  /** The moment on this server's clock, and never one to come. */
  onOurClock({ at, sentAt }: RelayTime): number {
    const now = this.now();
    return Math.min(now, now - (sentAt - at));
  }

  private change(id: string, may: (match: Match) => boolean, write: (match: Match) => void): Match | null {
    return this.database.transaction(() => {
      const match = this.byId(id);
      if (match === null || !may(match)) return match;
      write(match);
      const changed = this.byId(id);
      if (changed === null || changed.endedAt === null) return changed;
      if (!counts(match) && changed.state !== 'settled') return changed;
      this.database.run('UPDATE matches SET weight = NULL WHERE id = ?', id);
      this.database.run(
        `UPDATE match_players SET rating_before = NULL, rating_after = NULL, place_before = NULL,
           place_after = NULL WHERE match_id = ?`,
        id,
      );
      this.rate(match.season, changed.endedAt);
      return this.byId(id);
    });
  }

  /** Writes what the matches of a season that count add up to: its table, and what each match that ended at
   *  `since` or later did. The ones before it are as they were. */
  private rate(season: number, since: number): void {
    const counted = this.database.all<CountedMatch>(
      `SELECT id, ended_at AS endedAt, winner_id AS winner, account_id AS loser
       FROM matches JOIN match_players ON match_id = id AND account_id <> winner_id
       WHERE season_id = ? AND (state = 'settled' OR weight IS NOT NULL) ORDER BY ended_at, id`,
      season,
    );
    const { matches, standings } = rateSeason(counted);
    counted.forEach(({ id, endedAt, winner, loser }, index) => {
      const rated = matches[index];
      if (rated === undefined || endedAt < since) return;
      this.database.run('UPDATE matches SET weight = ? WHERE id = ?', rated.weight, id);
      this.writeChange(id, winner, rated.winner);
      this.writeChange(id, loser, rated.loser);
    });
    this.database.run('DELETE FROM standings WHERE season_id = ?', season);
    for (const { account, place, rating, deviation, won, lost, ratedAt } of standings) {
      this.database.run(
        `INSERT INTO standings (season_id, account_id, place, rating, deviation, won, lost, rated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        season,
        account,
        place,
        rating,
        deviation,
        won,
        lost,
        ratedAt,
      );
    }
  }

  private writeChange(id: string, account: string, change: RatingChange): void {
    this.database.run(
      `UPDATE match_players SET rating_before = ?, rating_after = ?, place_before = ?, place_after = ?
       WHERE match_id = ? AND account_id = ?`,
      change.before,
      change.after,
      change.placeBefore,
      change.placeAfter,
      id,
      account,
    );
  }

  private read({ sql, values }: Condition, limit: number, offset: number): Match[] {
    const rows = this.database.all<MatchRow>(
      `SELECT id, season_id AS season, state, relay, map, started_at AS startedAt, ended_at AS endedAt,
              winner_id AS winner, ending, left_by AS leftBy, tick, weight, recording_sha256 AS sha256,
              recording_bytes AS bytes, chat_hidden AS chatHidden, player.account_id AS account, seat, nation,
              (SELECT name FROM accounts WHERE accounts.id = player.account_id) AS name,
              EXISTS (SELECT 1 FROM ranked_bans WHERE account_id = player.account_id) AS banned,
              rating_before AS before, rating_after AS after, place_before AS placeBefore,
              place_after AS placeAfter
       FROM (SELECT * FROM matches WHERE ${sql} ORDER BY ${LATEST} LIMIT ? OFFSET ?)
       JOIN match_players AS player ON match_id = id ORDER BY ${LATEST}, seat`,
      ...values,
      limit,
      offset,
    );
    const matches = new Map<string, Match & { readonly players: MatchPlayer[] }>();
    for (const row of rows) {
      const match = matches.get(row.id) ?? { ...matchOf(row), players: [] };
      match.players.push(playerOf(row));
      matches.set(row.id, match);
    }
    return [...matches.values()];
  }
}

function matchOf(row: MatchRow): Omit<Match, 'players'> {
  const { sha256, bytes } = row;
  return {
    id: row.id,
    season: row.season,
    state: row.state,
    relay: row.relay,
    map: row.map,
    startedAt: row.startedAt,
    endedAt: row.endedAt,
    winner: row.winner,
    ending: row.ending,
    leftBy: row.leftBy,
    tick: row.tick,
    weight: row.weight,
    recording: sha256 === null || bytes === null ? null : { sha256, bytes },
    chatHidden: row.chatHidden !== 0,
  };
}

function playerOf(row: MatchRow): MatchPlayer {
  const { before, after, placeBefore, placeAfter } = row;
  return {
    account: row.account,
    name: row.name,
    banned: row.banned !== 0,
    seat: row.seat,
    nation: row.nation,
    change:
      before === null || after === null || placeAfter === null
        ? null
        : { before, after, placeBefore, placeAfter },
  };
}
