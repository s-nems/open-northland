import type { DatabaseSync } from 'node:sqlite';
import { ACCOUNTS } from './migrations/001-accounts.js';
import { RANKED } from './migrations/002-ranked.js';
import { ACCOUNT_RECOVERY } from './migrations/003-account-recovery.js';
import { MATCH_REPORTS } from './migrations/004-match-reports.js';
import { MATCH_RERUNS } from './migrations/005-match-reruns.js';
import { SEASON_ANNOUNCED } from './migrations/006-season-announced.js';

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
  { name: 'account recovery', sql: ACCOUNT_RECOVERY },
  { name: 'match reports', sql: MATCH_REPORTS },
  { name: 'match reruns', sql: MATCH_RERUNS },
  { name: 'season announced', sql: SEASON_ANNOUNCED },
];

/**
 * Brings `db` to the newest step in one transaction and returns the names of the steps it ran. A failed
 * step leaves the database as it was. The write lock makes a second process wait and then find nothing
 * to do.
 */
export function migrate(db: DatabaseSync, migrations: readonly Migration[] = MIGRATIONS): readonly string[] {
  // A step that rebuilds a table needs the checks off, and SQLite only switches them outside a transaction.
  db.exec('PRAGMA foreign_keys = OFF');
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
    if (pending.length > 0) {
      if (db.prepare('PRAGMA foreign_key_check').all().length > 0) {
        throw new Error('a migration left rows that refer to missing ones');
      }
      db.exec(`PRAGMA user_version = ${migrations.length}`);
    }
    db.exec('COMMIT');
    return pending.map(({ name }) => name);
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  } finally {
    db.exec('PRAGMA foreign_keys = ON');
  }
}
