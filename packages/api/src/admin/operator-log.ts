import type { Database } from '../db/database.js';

/** One change an operator made. */
export interface OperatorEntry {
  /** Epoch milliseconds. */
  readonly at: number;
  readonly operator: string;
  readonly action: string;
  /** The account, match or season it was about, by id: a name would outlive its deleted account here. */
  readonly subject: string;
  readonly detail: string;
  readonly reason: string;
}

export function recordChange(database: Database, entry: OperatorEntry): void {
  database.run(
    'INSERT INTO operator_log (logged_at, operator, action, subject, detail, reason) VALUES (?, ?, ?, ?, ?, ?)',
    entry.at,
    entry.operator,
    entry.action,
    entry.subject,
    entry.detail,
    entry.reason,
  );
}

/** The latest changes, first the newest; about one subject when it is named. */
export function changesMade(database: Database, limit: number, subject: string | null): OperatorEntry[] {
  return database.all<OperatorEntry>(
    `SELECT logged_at AS at, operator, action, subject, detail, reason FROM operator_log
     WHERE ? IS NULL OR subject = ? ORDER BY id DESC LIMIT ?`,
    subject,
    subject,
    limit,
  );
}
