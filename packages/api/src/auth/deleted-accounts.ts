import { appendFileSync, readFileSync } from 'node:fs';
import type { Database } from '../db/database.js';
import { codeOf, errorMessage, type Log } from '../log.js';

/** Beside the database, and no part of a copy of it. */
export const DELETED_ACCOUNTS_NAME = 'deleted-accounts.txt';
const OWNER_ONLY = 0o600;

/** The lines of a list with one id on each. Nobody checked that they are ids. */
export function readIdList(path: string): readonly string[] {
  const lines = readFileSync(path, 'utf8').split('\n');
  return [...new Set(lines.map((line) => line.trim()).filter((line) => line !== ''))];
}

/**
 * The ids of all deleted accounts in a file of their own. In a database put back from a copy, the accounts
 * deleted since the copy are alive again, and only this list still knows which.
 */
export class DeletedAccounts {
  constructor(
    private readonly path: string,
    private readonly log: Log,
  ) {}

  /** A list that takes no more must not make a deletion fail: `catchUp` mends it at a later start. */
  add(ids: readonly string[]): void {
    try {
      appendFileSync(this.path, ids.map((id) => `${id}\n`).join(''), { mode: OWNER_ONLY });
    } catch (error) {
      this.log('list of deleted accounts not written', { accounts: ids.length, error: errorMessage(error) });
    }
  }

  /** At a server's start: adds the deletions only the database knows, and tells of listed accounts that are
   *  there again. It deletes none of them, as the copy may have been put back because of the deletions. */
  catchUp(database: Database): void {
    const listed = this.read();
    const deleted = database.all<{ id: string }>('SELECT id FROM accounts WHERE deleted_at IS NOT NULL');
    const missing = deleted.map(({ id }) => id).filter((id) => !listed.has(id));
    // After an empty line, as a crash may have cut the last one short.
    this.add(missing.length === 0 ? [] : ['', ...missing]);
    const alive = 'SELECT id FROM accounts WHERE id = ? AND deleted_at IS NULL';
    const back = [...listed].filter((id) => database.get(alive, id) !== undefined).length;
    if (back > 0) this.log('deleted accounts are back', { accounts: back, list: this.path });
  }

  private read(): ReadonlySet<string> {
    try {
      return new Set(readIdList(this.path));
    } catch (error) {
      if (codeOf(error) !== 'ENOENT') {
        this.log('list of deleted accounts not read', { error: errorMessage(error) });
      }
      return new Set();
    }
  }
}
