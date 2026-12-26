import type { DatabaseSync } from 'node:sqlite';
import { ACCOUNTS } from './migrations/001-accounts.js';
import { RANKED } from './migrations/002-ranked.js';

/** One step of the schema. */
export interface Migration {
  readonly name: string;
  readonly sql: string;
}

/** Every step in order; a database's `user_version` counts the ones it has. Accounts are the players' own
 *  data, so a released step never changes: add the next one instead. */
export const MIGRATIONS: readonly Migration[] = [
  { name: 'accounts', sql: ACCOUNTS },
  { name: 'ranked', sql: RANKED },
];

/**
 * Brings `db` to the newest step in one transaction and returns the names of the steps it ran. A failed
 * step leaves the database as it was. The write lock makes a second process wait and then find nothing
 * to do.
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
    const pending = migrations.slice(version);
    for (const { sql } of pending) db.exec(sql);
    if (pending.length > 0) db.exec(`PRAGMA user_version = ${migrations.length}`);
    db.exec('COMMIT');
    return pending.map(({ name }) => name);
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}
