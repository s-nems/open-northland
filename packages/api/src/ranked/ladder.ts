import { RANKED_PAGE, type RankedRegion } from '@open-northland/data';
import type { Database } from '../db/database.js';
import type { Standing } from './season-table.js';

/** Points of a player's rating chart; a longer season shows its latest part. */
const HISTORY_POINTS = 1000;

export interface LadderRow extends Omit<Standing, 'deviation'> {
  /** Null for a deleted account. */
  readonly name: string | null;
  readonly banned: boolean;
  readonly region: RankedRegion | null;
}

export interface LadderFilter {
  readonly region: RankedRegion | null;
  /** Part of an account's name key; empty for every name. */
  readonly nameKey: string;
}

export interface LadderPage {
  readonly total: number;
  readonly offset: number;
  readonly rows: readonly LadderRow[];
}

export interface SeasonPlace extends Pick<Standing, 'place' | 'rating' | 'won' | 'lost'> {
  readonly season: number;
}

const FILTERED = `
  FROM standings JOIN accounts ON accounts.id = standings.account_id
    LEFT JOIN ranked_regions AS asked
      ON asked.season_id = standings.season_id AND asked.account_id = standings.account_id
  WHERE standings.season_id = ? AND (? IS NULL OR region = ?) AND (? = '' OR instr(name_key, ?) > 0)`;

/** Reads of the tables the matches add up to. Names come from the accounts each time, so a rename or a
 *  deletion needs nobody to tell the ladder. */
export class Ladder {
  constructor(private readonly database: Database) {}

  /** One page from a row number on, or laid around an account's row; from the top when the filter leaves
   *  that account out of the season. */
  page(
    season: number,
    { region, nameKey }: LadderFilter,
    from: number | { readonly around: string },
  ): LadderPage {
    const filter = [season, region, region, nameKey, nameKey];
    const count = (more: string, ...values: readonly (string | number)[]): number =>
      this.database.get<{ total: number }>(
        `SELECT count(*) AS total ${FILTERED} ${more}`,
        ...filter,
        ...values,
      )?.total ?? 0;
    const above = 'AND place < (SELECT place FROM standings WHERE season_id = ? AND account_id = ?)';
    const offset =
      typeof from === 'number'
        ? from
        : Math.max(0, count(above, season, from.around) - Math.floor(RANKED_PAGE / 2));
    const total = count('');
    // The database would read every row up to an offset past the end.
    if (offset >= total) return { total, offset, rows: [] };
    const rows = this.database.all<Omit<LadderRow, 'banned'> & { readonly banned: number }>(
      `SELECT standings.account_id AS account, place, rating, won, lost, rated_at AS ratedAt, name, region,
              EXISTS (SELECT 1 FROM ranked_bans WHERE account_id = standings.account_id) AS banned
       ${FILTERED} ORDER BY place LIMIT ? OFFSET ?`,
      ...filter,
      RANKED_PAGE,
      offset,
    );
    return { total, offset, rows: rows.map((row) => ({ ...row, banned: row.banned !== 0 })) };
  }

  /** The first `count` of a season. */
  best(season: number, count: number): readonly Pick<LadderRow, 'account' | 'name' | 'place' | 'rating'>[] {
    return this.database.all<Pick<LadderRow, 'account' | 'name' | 'place' | 'rating'>>(
      `SELECT account_id AS account, name, place, rating FROM standings
         JOIN accounts ON accounts.id = account_id WHERE season_id = ? ORDER BY place LIMIT ?`,
      season,
      count,
    );
  }

  /** The rating after each match of the season that counts, the oldest first. */
  history(season: number, account: string): readonly { readonly at: number; readonly rating: number }[] {
    return this.database
      .all<{ at: number; rating: number }>(
        `SELECT ended_at AS at, rating_after AS rating FROM match_players JOIN matches ON id = match_id
         WHERE account_id = ? AND season_id = ? AND weight IS NOT NULL
         ORDER BY ended_at DESC, id DESC LIMIT ?`,
        account,
        season,
        HISTORY_POINTS,
      )
      .reverse();
  }

  /** Where the account stands in every season it has a place in. */
  places(account: string): readonly SeasonPlace[] {
    return this.database.all<SeasonPlace>(
      'SELECT season_id AS season, place, rating, won, lost FROM standings WHERE account_id = ?',
      account,
    );
  }
}
