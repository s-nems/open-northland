import { chmodSync, closeSync, mkdirSync, openSync, statSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync, type SQLInputValue, type StatementSync } from 'node:sqlite';
import { type Migration, migrate } from './migrations.js';

export const DATABASE_FILE = 'api.sqlite';
export const MEMORY_DATABASE = ':memory:';
/** Only the server's own user may list the directory: the file holds password hashes. */
const PRIVATE_DIR = 0o700;
/** Or read it, whatever directory it lies in. */
const PRIVATE_FILE = 0o600;
const PERMISSIONS = 0o777;
/** How long a write waits for another process, such as an operator command. The whole server waits with
 *  it, so such a command keeps its transactions short. */
const BUSY_TIMEOUT_MS = 5000;

/**
 * One SQLite connection. Calls are synchronous, so nothing runs between two statements of one function
 * without an `await`; a `transaction` also keeps other processes and a crash out of the middle.
 */
export class Database {
  private readonly statements = new Map<string, StatementSync>();
  private writing = false;
  /** What waits for the transaction under way. */
  private afterwards: (() => void)[] = [];

  constructor(private readonly db: DatabaseSync) {}

  /** The first row, typed by the caller: the tables are STRICT, so a column holds what its schema says. */
  get<Row extends object>(sql: string, ...values: SQLInputValue[]): Row | undefined {
    return this.prepared(sql).get(...values) as Row | undefined;
  }

  all<Row extends object>(sql: string, ...values: SQLInputValue[]): Row[] {
    return this.prepared(sql).all(...values) as Row[];
  }

  /** Runs a write and returns how many rows it changed. */
  run(sql: string, ...values: SQLInputValue[]): number {
    return Number(this.prepared(sql).run(...values).changes);
  }

  /** Commits everything `work` writes, or nothing when it throws. Called inside another transaction it
   *  joins that one. `work` must not await: other requests would write into its transaction. */
  transaction<T>(work: () => T): T {
    if (this.writing) return work();
    this.db.exec('BEGIN IMMEDIATE');
    this.writing = true;
    let result: T;
    try {
      result = work();
      if (result instanceof Promise) throw new Error('a transaction cannot be asynchronous');
      this.db.exec('COMMIT');
    } catch (error) {
      this.afterwards = [];
      try {
        this.db.exec('ROLLBACK');
      } catch {
        // SQLite ended the transaction itself, as on a full disk.
      }
      throw error;
    } finally {
      this.writing = false;
    }
    for (const waiting of this.afterwards.splice(0)) waiting();
    return result;
  }

  /** Runs `work` once the transaction under way is committed, never when it is undone; at once outside one. */
  afterCommit(work: () => void): void {
    if (this.writing) this.afterwards.push(work);
    else work();
  }

  /** Moves every commit into the database file and empties the log, so what a deletion overwrote is gone
   *  from both. A reader in another process puts it off to the next one, a transaction to its end. */
  checkpoint(): void {
    this.afterCommit(() => this.db.exec('PRAGMA wal_checkpoint(TRUNCATE)'));
  }

  close(): void {
    this.statements.clear();
    this.db.close();
  }

  private prepared(sql: string): StatementSync {
    let statement = this.statements.get(sql);
    if (statement === undefined) {
      statement = this.db.prepare(sql);
      this.statements.set(sql, statement);
    }
    return statement;
  }
}

export interface OpenedDatabase {
  readonly database: Database;
  /** The migration steps this opening ran. */
  readonly migrated: readonly string[];
}

/** Opens the database at `path`, made with its directory when missing, and migrates it. */
export function openDatabase(path: string, migrations?: readonly Migration[]): OpenedDatabase {
  if (path !== MEMORY_DATABASE) {
    mkdirSync(dirname(path), { recursive: true, mode: PRIVATE_DIR });
    keepPrivate(path);
  }
  const db = new DatabaseSync(path);
  try {
    db.exec(`PRAGMA busy_timeout = ${BUSY_TIMEOUT_MS}`);
    db.exec('PRAGMA journal_mode = WAL');
    // An answered write survives a power cut; NORMAL could lose the last ones.
    db.exec('PRAGMA synchronous = FULL');
    // Deleted rows are overwritten, not only unlinked; `checkpoint` brings that to the file.
    db.exec('PRAGMA secure_delete = ON');
    const migrated = migrate(db, migrations);
    return { database: new Database(db), migrated };
  } catch (error) {
    db.close();
    throw error;
  }
}

/** Makes the database file, when missing, and takes it out of everybody else's reach. SQLite gives the log and
 *  its index the mode the database has when they are made, so this comes before the log is switched on. */
function keepPrivate(path: string): void {
  closeSync(openSync(path, 'a', PRIVATE_FILE));
  for (const file of [path, `${path}-wal`, `${path}-shm`]) {
    const stats = statSync(file, { throwIfNoEntry: false });
    if (stats !== undefined && (stats.mode & PERMISSIONS) !== PRIVATE_FILE) chmodSync(file, PRIVATE_FILE);
  }
}
