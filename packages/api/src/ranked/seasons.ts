import type { RankedSeasonState } from '@open-northland/data';
import { MAX_SEASON_NAME_LENGTH, parseLine } from '@open-northland/net-protocol';
import type { Database } from '../db/database.js';

export interface Season {
  readonly id: number;
  readonly name: string;
  readonly startsAt: number;
  /** When the next season starts; null while none is planned. */
  readonly endsAt: number | null;
  /** Its matches without a result yet. */
  readonly pending: number;
}

export function seasonState({ startsAt, endsAt, pending }: Season, now: number): RankedSeasonState {
  if (now < startsAt) return 'upcoming';
  if (endsAt === null || now < endsAt) return 'running';
  return pending > 0 ? 'closing' : 'final';
}

/** The seasons an operator made. One runs until the next starts, so there is never more than one. */
export class Seasons {
  constructor(
    private readonly database: Database,
    /** Epoch milliseconds. */
    private readonly now: () => number,
  ) {}

  /** Every season, the newest first. */
  list(): Season[] {
    return this.database.all<Season>(
      `SELECT id, name, starts_at AS startsAt, lead(starts_at) OVER (ORDER BY starts_at) AS endsAt,
              (SELECT count(*) FROM matches
               WHERE season_id = seasons.id AND state IN ('running', 'review')) AS pending
       FROM seasons ORDER BY starts_at DESC`,
    );
  }

  byId(id: number): Season | null {
    return this.list().find((season) => season.id === id) ?? null;
  }

  /** The season a match belongs to that starts at `time`; null before the first one. */
  at(time: number): Season | null {
    return this.list().find(({ startsAt }) => startsAt <= time) ?? null;
  }

  current(): Season | null {
    return this.at(this.now());
  }

  /** The season that runs, once for each, and the one before it; null when it was given already. The database
   *  remembers, so neither a restart nor a start while the server was down makes a difference. */
  takeBegun(): { readonly season: Season; readonly before: Season | null } | null {
    const now = this.now();
    const [season, before = null] = this.list().filter(({ startsAt }) => startsAt <= now);
    if (season === undefined) return null;
    const waits = 'FROM seasons WHERE id = ? AND announced = 0';
    // Looked up first: a write waits for an operator's command under way, and there is seldom one to make.
    if (this.database.get(`SELECT 1 ${waits}`, season.id) === undefined) return null;
    this.database.run('UPDATE seasons SET announced = 1 WHERE id = ?', season.id);
    return { season, before };
  }

  /** Makes a season that starts at `at`, or now, and ends the one before it. `replace` takes back the latest
   *  season first: one that still waits for its start, or that runs without a match yet. */
  start(name: string, at: number | null = null, replace = false): Season {
    const title = parseLine(name, 'the season name', MAX_SEASON_NAME_LENGTH);
    return this.database.transaction(() => {
      const now = this.now();
      const startsAt = at ?? now;
      const [latest] = this.list();
      if (latest !== undefined && replace) this.takeBack(latest);
      else if (latest !== undefined && latest.startsAt > now) {
        throw new Error(`"${latest.name}" still waits for its start and must be replaced`);
      }
      const running = this.current();
      if (startsAt < now || startsAt === running?.startsAt) {
        throw new Error('a season starts after now and after the one before it');
      }
      this.database.run('INSERT INTO seasons (name, starts_at) VALUES (?, ?)', title, startsAt);
      const made = this.at(startsAt);
      if (made === null) throw new Error('the season was not stored');
      return made;
    });
  }

  /** Undoes the start of the latest season, so the one before it goes on. */
  private takeBack({ id, name }: Season): void {
    if (this.database.get('SELECT 1 FROM matches WHERE season_id = ?', id) !== undefined) {
      throw new Error(`"${name}" has matches already and cannot be replaced`);
    }
    // Set by whoever asked for a ticket; the next one sets it anew.
    this.database.run('DELETE FROM ranked_regions WHERE season_id = ?', id);
    this.database.run('DELETE FROM seasons WHERE id = ?', id);
  }
}
