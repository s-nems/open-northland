import { existsSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { type Database, openDatabase } from '../db/database.js';
import { MIGRATIONS } from '../db/migrations.js';

/** Opens the database a server of this build runs on. It makes none, as a mistyped directory would then
 *  look like an empty server, and never migrates one under a server of another build. */
export function openServedDatabase(path: string): Database {
  if (!existsSync(path)) {
    throw new Error(
      `there is no database at ${path}: ON_API_DB_DIR names its directory, and the server makes it`,
    );
  }
  const db = new DatabaseSync(path);
  const version = Number(db.prepare('PRAGMA user_version').get()?.user_version ?? 0);
  db.close();
  if (version !== MIGRATIONS.length) {
    throw new Error(
      `the database is at step ${version} and this build knows ${MIGRATIONS.length}: use the commands of the server's own build`,
    );
  }
  return openDatabase(path).database;
}
