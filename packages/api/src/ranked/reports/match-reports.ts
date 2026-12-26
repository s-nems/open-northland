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
      `INSERT INTO match_reports (match_id, reporter_id, reported_id, reason, note, reported_at)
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
      `SELECT match_id AS match, reported_at AS at, reason, note, reporter_id AS by, reported_id AS player,
              (SELECT name FROM accounts WHERE id = reporter_id) AS byName,
              (SELECT name FROM accounts WHERE id = reported_id) AS playerName
       FROM match_reports WHERE (? IS NULL OR match_id = ?) AND (? IS NULL OR reported_id = ?)
       ORDER BY reported_at DESC, match_id, reporter_id LIMIT ?`,
      match,
      match,
      player,
      player,
      limit,
    );
  }
}
