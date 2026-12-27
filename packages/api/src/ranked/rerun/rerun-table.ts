import type { Database } from '../../db/database.js';

/** What came of a re-run. */
export type RerunResult =
  /** The match was in review and ended as its re-run did. */
  | 'decided'
  /** The match is in review and its re-run could not tell its end. */
  | 'undecided'
  /** The points stand, and the re-run ended the same. */
  | 'agreed'
  /** The points stand, but the re-run ended otherwise, so the match is in review. */
  | 'disputed'
  /** Nobody waits for the match. */
  | 'noted'
  /** The recording cannot be played here. */
  | 'refused'
  /** The run broke off. */
  | 'unfinished'
  /** Something was missing, and it is tried again. */
  | 'later';

export interface RerunEntry {
  readonly match: string;
  /** Epoch milliseconds of the operator's request nobody took up yet. */
  readonly askedAt: number | null;
  /** When the run going on now began. */
  readonly beganAt: number | null;
  /** When the last one ended; null before the first. */
  readonly ranAt: number | null;
  readonly result: RerunResult | null;
  /** For the operator; it names players by their seat. */
  readonly note: string;
  readonly retryAt: number | null;
}

/** A relay sends the recording right after the result. One that has not come this long after the match may never
 *  come. */
const RECORDING_LATE_MS = 60 * 60_000;

const ENTRY = `match_id AS match, asked_at AS askedAt, began_at AS beganAt, ran_at AS ranAt, result, note,
  retry_at AS retryAt`;
/** A match nobody ran yet, or whose next try is due. */
const DUE = '(ran_at IS NULL OR retry_at <= ?)';
const RECORDED =
  'SELECT id FROM matches LEFT JOIN match_reruns ON match_id = id WHERE recording_sha256 IS NOT NULL';

/** Which matches were run again and which wait for it. The operator's commands write their requests here,
 *  and the server takes them up. */
export class RerunTable {
  constructor(
    private readonly database: Database,
    /** Epoch milliseconds. */
    private readonly now: () => number,
  ) {}

  of(match: string): RerunEntry | null {
    return (
      this.database.get<RerunEntry>(`SELECT ${ENTRY} FROM match_reruns WHERE match_id = ?`, match) ?? null
    );
  }

  /** The latest first. */
  list(limit: number): RerunEntry[] {
    const sql = `SELECT ${ENTRY} FROM match_reruns ORDER BY coalesce(asked_at, began_at, ran_at) DESC, match_id LIMIT ?`;
    return this.database.all<RerunEntry>(sql, limit);
  }

  /** Asks the server for a run of the match, whatever came of the last one and without waiting for its next
   *  try. */
  ask(match: string): void {
    this.database.run(
      `INSERT INTO match_reruns (match_id, asked_at) VALUES (?, ?)
       ON CONFLICT DO UPDATE SET asked_at = excluded.asked_at, retry_at = NULL`,
      match,
      this.now(),
    );
  }

  /** The match an operator waits for, else the one that has been in review the longest. */
  nextWaiting(): string | null {
    return (
      this.first(
        `SELECT match_id AS id FROM match_reruns
         WHERE asked_at IS NOT NULL AND (retry_at IS NULL OR retry_at <= ?) ORDER BY asked_at LIMIT 1`,
      ) ?? this.first(`${RECORDED} AND state = 'review' AND ${DUE} ORDER BY ended_at, id LIMIT 1`)
    );
  }

  /** The next settled match nobody has checked. What an operator decided needs no check, nor does a match
   *  given up before its game began: there is no tick to play. */
  nextUnchecked(): string | null {
    return this.first(
      `${RECORDED} AND state = 'settled' AND ending IS NOT 'operator' AND tick IS NOT 0 AND ${DUE} ORDER BY ended_at, id LIMIT 1`,
    );
  }

  /** The matches in review the server will not decide by itself: run without an answer, or without a recording
   *  for too long. */
  leftToOperator(): number {
    const sql = `SELECT count(*) AS total FROM matches LEFT JOIN match_reruns ON match_id = id
       WHERE state = 'review' AND asked_at IS NULL AND began_at IS NULL
         AND ((recording_sha256 IS NULL AND ended_at <= ?) OR (ran_at IS NOT NULL AND retry_at IS NULL))`;
    return this.database.get<{ total: number }>(sql, this.now() - RECORDING_LATE_MS)?.total ?? 0;
  }

  begin(match: string): void {
    this.database.run(
      `INSERT INTO match_reruns (match_id, began_at) VALUES (?, ?)
       ON CONFLICT DO UPDATE SET began_at = excluded.began_at`,
      match,
      this.now(),
    );
  }

  /** The run ended, or there can be none. With `retryAt` it is tried again then, and an operator's request
   *  stands until it is. */
  end(match: string, result: RerunResult, note: string, retryAt: number | null = null): void {
    this.database.run(
      `INSERT INTO match_reruns (match_id, ran_at, result, note, retry_at) VALUES (?, ?, ?, ?, ?)
       ON CONFLICT DO UPDATE SET asked_at = iif(excluded.retry_at IS NULL, NULL, asked_at), began_at = NULL,
         ran_at = excluded.ran_at, result = excluded.result, note = excluded.note, retry_at = excluded.retry_at`,
      match,
      this.now(),
      result,
      note,
      retryAt,
    );
  }

  /** The server stopped the run itself: it starts anew another time. */
  release(match: string): void {
    this.database.run('UPDATE match_reruns SET began_at = NULL WHERE match_id = ?', match);
  }

  /** The matches whose run ended with the server that ran them. */
  brokenOff(): readonly string[] {
    return this.database
      .all<{ id: string }>('SELECT match_id AS id FROM match_reruns WHERE began_at IS NOT NULL')
      .map(({ id }) => id);
  }

  private first(sql: string): string | null {
    return this.database.get<{ id: string }>(sql, this.now())?.id ?? null;
  }
}
