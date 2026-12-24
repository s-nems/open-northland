import type { RankedSettingsFile } from '@open-northland/data';
import type { Database } from '../db/database.js';
import type { PublicRead } from '../http/public-reads.js';
import type { Budget } from '../http/rate-limiter.js';
import { Ladder } from './ladder.js';
import { Matches } from './matches.js';
import { RankedPlayers } from './players.js';
import { rankedReads } from './reads.js';
import { MatchReports } from './reports/match-reports.js';
import { RerunTable } from './rerun/rerun-table.js';
import { type Season, Seasons } from './seasons.js';

export const RANKED_PREFIX = '/v1/ranked/';
/** The end screen leads to the ladder, so an answer may lag behind a match by seconds, not minutes. */
export const RANKED_MAX_AGE_SECONDS = 10;
/** Two a second all the time: far above a player who types a name into the ladder's search. */
export const RANKED_READS: Budget = { name: 'reads', amount: 1200, windowMs: 10 * 60_000 };

export interface RankedOptions {
  readonly database: Database;
  readonly settings: { current(): Promise<RankedSettingsFile | null> };
  /** Epoch milliseconds. */
  readonly now?: () => number;
}

/**
 * Ranked play: seasons, matches and the ladder they add up to. It knows accounts by their id and reads
 * their names; the accounts know nothing of it.
 */
export class Ranked {
  readonly database: Database;
  readonly now: () => number;
  readonly settings: RankedOptions['settings'];
  readonly seasons: Seasons;
  readonly matches: Matches;
  readonly players: RankedPlayers;
  readonly ladder: Ladder;
  readonly reports: MatchReports;
  readonly reruns: RerunTable;
  readonly reads: readonly PublicRead[];

  constructor({ database, settings, now = Date.now }: RankedOptions) {
    this.database = database;
    this.now = now;
    this.settings = settings;
    this.seasons = new Seasons(database, now);
    this.matches = new Matches(database, this.seasons, now);
    this.players = new RankedPlayers(database, this.seasons, now);
    this.ladder = new Ladder(database);
    this.reports = new MatchReports(database, now);
    this.reruns = new RerunTable(database, now);
    this.reads = rankedReads(this);
  }

  /** What a match that starts now is played under; null while none may start. A match under way keeps
   *  what it started with: nothing here is asked about it again. */
  async open(): Promise<{ readonly season: Season; readonly settings: RankedSettingsFile } | null> {
    const settings = await this.settings.current();
    if (settings === null || !settings.accepting) return null;
    if (settings.closesAt !== null && this.now() >= Date.parse(settings.closesAt)) return null;
    const season = this.seasons.current();
    return season === null ? null : { season, settings };
  }
}
