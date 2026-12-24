import type { RankedRegion } from '@open-northland/data';
import type { Database } from '../db/database.js';
import { afterGame, REPEAT_WINDOW_MS, repeatWeight } from './rating.js';
import { type Standing, skillAt } from './season-table.js';
import type { Seasons } from './seasons.js';

/** Points as players read them: whole. */
export const shownRating = Math.round;

export interface Stakes {
  /** The share of the points this repeat of the pair counts for. */
  readonly weight: number;
  /** By account: what a win gives and a loss takes, as whole positive numbers. */
  readonly points: Readonly<Record<string, { readonly win: number; readonly loss: number }>>;
}

/** What the ladder knows of an account beside its matches. */
export class RankedPlayers {
  constructor(
    private readonly database: Database,
    private readonly seasons: Seasons,
    /** Epoch milliseconds. */
    private readonly now: () => number,
  ) {}

  /** The account's name now: null for a deleted account, undefined for an id nobody ever had. */
  name(account: string): string | null | undefined {
    return this.database.get<{ name: string | null }>('SELECT name FROM accounts WHERE id = ?', account)
      ?.name;
  }

  /** The account's row of a season's table; null before its first settled match. */
  standing(season: number, account: string): Standing | null {
    const row = this.database.get<Standing>(
      `SELECT account_id AS account, place, rating, deviation, won, lost, rated_at AS ratedAt
       FROM standings WHERE season_id = ? AND account_id = ?`,
      season,
      account,
    );
    return row ?? null;
  }

  /** The matches of a season the account left in their first minutes. */
  earlyExits(season: number, account: string): number {
    const sql =
      "SELECT count(*) AS total FROM matches WHERE left_by = ? AND season_id = ? AND state = 'aborted'";
    return this.database.get<{ total: number }>(sql, account, season)?.total ?? 0;
  }

  /** What a match between the two would move if it ended now; null without a season. */
  stakes(a: string, b: string): Stakes | null {
    const season = this.seasons.current();
    if (season === null) return null;
    const now = this.now();
    const skillOf = (account: string) => skillAt(this.standing(season.id, account), now);
    const weight = repeatWeight(this.meetings(season.id, a, b, now - REPEAT_WINDOW_MS));
    const pointsOf = (account: string, opponent: string) => {
      const mine = skillOf(account);
      const theirs = skillOf(opponent);
      const shown = shownRating(mine.rating);
      return {
        win: shownRating(afterGame(mine, theirs, true, weight).rating) - shown,
        loss: shown - shownRating(afterGame(mine, theirs, false, weight).rating),
      };
    };
    return { weight, points: { [a]: pointsOf(a, b), [b]: pointsOf(b, a) } };
  }

  /** How often `account` beat `opponent` in the season. */
  wins(season: number, account: string, opponent: string): number {
    const counted = this.database.get<{ total: number }>(
      `SELECT count(*) AS total FROM matches JOIN match_players ON match_id = id AND account_id = ?
       WHERE season_id = ? AND weight IS NOT NULL AND winner_id = ?`,
      opponent,
      season,
      account,
    );
    return counted?.total ?? 0;
  }

  region(season: number, account: string): RankedRegion | null {
    const sql = 'SELECT region FROM ranked_regions WHERE season_id = ? AND account_id = ?';
    return this.database.get<{ region: RankedRegion }>(sql, season, account)?.region ?? null;
  }

  /** Remembers where the account last asked to play from. */
  setRegion(season: number, account: string, region: RankedRegion): void {
    this.database.run(
      `INSERT INTO ranked_regions (season_id, account_id, region) VALUES (?, ?, ?)
       ON CONFLICT DO UPDATE SET region = excluded.region`,
      season,
      account,
      region,
    );
  }

  /** Whether the account is kept from new matches. What it played stands, its place included. */
  isBanned(account: string): boolean {
    return this.database.get('SELECT 1 FROM ranked_bans WHERE account_id = ?', account) !== undefined;
  }

  /** Whether the account was banned or deleted by the time a match started. */
  wasBarred(account: string, startedAt: number): boolean {
    return (
      this.database.get(
        `SELECT 1 FROM accounts LEFT JOIN ranked_bans ON account_id = id
         WHERE id = ? AND (deleted_at <= ? OR since <= ?)`,
        account,
        startedAt,
        startedAt,
      ) !== undefined
    );
  }

  /** Bans the account or lifts the ban; false when it was so already. */
  setBanned(account: string, banned: boolean): boolean {
    return banned
      ? this.database.run('INSERT OR IGNORE INTO ranked_bans VALUES (?, ?)', account, this.now()) > 0
      : this.database.run('DELETE FROM ranked_bans WHERE account_id = ?', account) > 0;
  }

  private meetings(season: number, a: string, b: string, since: number): number {
    const counted = this.database.get<{ total: number }>(
      `SELECT count(*) AS total FROM matches
         JOIN match_players AS one ON one.match_id = id AND one.account_id = ?
         JOIN match_players AS two ON two.match_id = id AND two.account_id = ?
       WHERE season_id = ? AND weight IS NOT NULL AND ended_at > ?`,
      a,
      b,
      season,
      since,
    );
    return counted?.total ?? 0;
  }
}
