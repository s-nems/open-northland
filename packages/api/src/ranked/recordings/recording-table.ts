import type { Database } from '../../db/database.js';

export interface Recording {
  readonly sha256: string;
  readonly bytes: number;
}

export interface ForgettableRecording {
  /** The match it is of. */
  readonly id: string;
  readonly gone: ReadonlySet<string>;
}

/** A recording of a match that is decided. */
const SPARE = "recording_sha256 IS NOT NULL AND state NOT IN ('running', 'review')";

/** Which matches have a recording stored, and what the database says of its file. */
export class RecordingTable {
  constructor(private readonly database: Database) {}

  /** The recording of the match, null when it has none. */
  of(match: string): Recording | null {
    const sql = `SELECT recording_sha256 AS sha256, recording_bytes AS bytes FROM matches
       WHERE id = ? AND recording_sha256 IS NOT NULL`;
    return this.database.get<Recording>(sql, match) ?? null;
  }

  /** Notes the recording stored for the match. The first one stays. */
  attach(match: string, { sha256, bytes }: Recording): void {
    const sql =
      'UPDATE matches SET recording_sha256 = ?, recording_bytes = ? WHERE id = ? AND recording_sha256 IS NULL';
    this.database.run(sql, sha256, bytes, match);
  }

  /** Forgets the match's recording, whose file is gone. */
  detach(match: string): void {
    this.database.run(
      'UPDATE matches SET recording_sha256 = NULL, recording_bytes = NULL WHERE id = ?',
      match,
    );
  }

  /** The match that ended first of those whose recording nobody needs to decide it. */
  oldestSpare(): string | null {
    const sql = `SELECT id FROM matches WHERE ${SPARE} ORDER BY ended_at, id LIMIT 1`;
    return this.database.get<{ id: string }>(sql)?.id ?? null;
  }

  /** A decided match whose recording still holds the words of an account deleted by `cutoff`, with the
   *  accounts that is so of; null when there is none. Those in `except` are passed over. */
  nextToForget(cutoff: number, except: ReadonlySet<string>): ForgettableRecording | null {
    const rows = this.database.all<{ id: string }>(
      `SELECT matches.id AS id FROM matches JOIN match_players ON match_id = matches.id JOIN accounts ON accounts.id = account_id
       WHERE ${SPARE} AND deleted_at > recording_forgot_to AND deleted_at <= ? ORDER BY matches.id`,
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
  forgot(match: string, { sha256, bytes }: Recording, cutoff: number): void {
    this.database.run(
      `UPDATE matches SET recording_sha256 = ?, recording_bytes = ?, recording_forgot_to = ?
       WHERE id = ? AND recording_sha256 IS NOT NULL`,
      sha256,
      bytes,
      cutoff,
      match,
    );
  }

  totals(): { readonly count: number; readonly bytes: number } {
    const sql = `SELECT count(*) AS count, coalesce(sum(recording_bytes), 0) AS bytes
       FROM matches WHERE recording_sha256 IS NOT NULL`;
    return this.database.get<{ count: number; bytes: number }>(sql) ?? { count: 0, bytes: 0 };
  }
}
