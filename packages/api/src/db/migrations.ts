import { createHash } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import { ACCOUNTS } from './migrations/001-accounts.js';
import { RANKED } from './migrations/002-ranked.js';

/** One step of the schema. */
export interface Migration {
  readonly name: string;
  readonly sql: string;
}

/**
 * Every step in order. Accounts are the players' own data, so a released step never changes: add the next
 * one instead. One that rebuilds a table others refer to needs `PRAGMA foreign_keys = OFF` before the
 * transaction of `migrate` and a `foreign_key_check` at its end.
 */
export const MIGRATIONS: readonly Migration[] = [
  { name: 'accounts', sql: ACCOUNTS },
  { name: 'ranked', sql: RANKED },
];

/** The steps a database has, which its `user_version` counts. */
const STEPS = `CREATE TABLE IF NOT EXISTS migrations (
  step INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  sha256 TEXT NOT NULL,
  ran_at INTEGER NOT NULL
) STRICT`;

/** The hash of what a step does: its comments may still be reworded. */
function hashOf({ sql }: Migration): string {
  const bare = sql.replace(/--.*$/gm, '').replace(/\s+/g, ' ').trim();
  return createHash('sha256').update(bare).digest('hex');
}

/**
 * Brings `db` to the newest step in one transaction and returns the names of the steps it ran. A failed
 * step leaves the database as it was, and so does one it ran in another form: this build's queries may not
 * fit its tables. The write lock makes a second process wait and then find nothing to do.
 */
export function migrate(db: DatabaseSync, migrations: readonly Migration[] = MIGRATIONS): readonly string[] {
  db.exec('BEGIN IMMEDIATE');
  try {
    const version = Number(db.prepare('PRAGMA user_version').get()?.user_version ?? 0);
    if (version > migrations.length) {
      throw new Error(
        `the database is at step ${version} and this build knows ${migrations.length}: run a newer build`,
      );
    }
    db.exec(STEPS);
    const known = db.prepare('SELECT sha256 FROM migrations WHERE step = ?');
    const note = db.prepare('INSERT INTO migrations (step, name, sha256, ran_at) VALUES (?, ?, ?, ?)');
    const ran: string[] = [];
    for (const [index, migration] of migrations.entries()) {
      const step = index + 1;
      const hash = hashOf(migration);
      if (step > version) {
        db.exec(migration.sql);
        note.run(step, migration.name, hash, Date.now());
        ran.push(migration.name);
      } else if (known.get(step)?.sha256 !== hash) {
        throw new Error(`the database ran another step ${step} (${migration.name}) than this build has`);
      }
    }
    if (ran.length > 0) db.exec(`PRAGMA user_version = ${migrations.length}`);
    db.exec('COMMIT');
    return ran;
  } catch (error) {
    rollBack(db);
    throw error;
  }
}

/** Undoes the transaction under way after a failure in it. */
export function rollBack(db: DatabaseSync): void {
  try {
    db.exec('ROLLBACK');
  } catch {
    // SQLite ended it itself, as on a full disk.
  }
}
