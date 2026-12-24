import type { RankedReportReason } from '@open-northland/data';
import type { Database } from '../../db/database.js';

export interface MatchReport {
  readonly match: string;
  readonly at: number;
  /** Who reports, and the name now: null for a deleted account. */
  readonly by: string;
  readonly byName: string | null;
  readonly player: string;
  readonly playerName: string | null;
  readonly reason: RankedReportReason;
  readonly note: string;
}

export interface ReportFilter {
  readonly match?: string | null;
  /** The account reported. */
  readonly player?: string | null;
}

/** What players reported about each other's matches, for the operator to read. */
export class MatchReports {
  constructor(
    private readonly database: Database,
    /** Epoch milliseconds. */
    private readonly now: () => number,
  ) {}

  /** Keeps the first report of an account about a match; a further one changes nothing. */
  add(report: Pick<MatchReport, 'match' | 'by' | 'player' | 'reason' | 'note'>): void {
    this.database.run(
      `INSERT INTO match_reports (match_id, account_id, player_id, reason, note, at)
       VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT DO NOTHING`,
      report.match,
      report.by,
      report.player,
      report.reason,
      report.note,
      this.now(),
    );
  }

  /** The latest first. */
  list({ match = null, player = null }: ReportFilter, limit: number): MatchReport[] {
    return this.database.all<MatchReport>(
      `SELECT match_id AS match, at, reason, note, account_id AS by, player_id AS player,
              (SELECT name FROM accounts WHERE id = account_id) AS byName,
              (SELECT name FROM accounts WHERE id = player_id) AS playerName
       FROM match_reports WHERE (? IS NULL OR match_id = ?) AND (? IS NULL OR player_id = ?)
       ORDER BY at DESC, match_id, account_id LIMIT ?`,
      match,
      match,
      player,
      player,
      limit,
    );
  }
}
