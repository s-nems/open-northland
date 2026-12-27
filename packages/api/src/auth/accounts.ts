import type { Database } from '../db/database.js';
import type { DeletedAccounts } from './deleted-accounts.js';
import { DAY_MS } from './durations.js';
import { accountNameKey } from './name-key.js';
import { newId } from './secrets.js';

/** The least time between two renames of one account, and how long the name given up waits for it: nobody
 *  else may take it over and pose as its former owner. */
const RENAME_INTERVAL_MS = 30 * DAY_MS;

/** An account that is not deleted. */
export interface AccountRow {
  readonly id: string;
  readonly name: string;
  readonly nameKey: string;
  readonly renamedAt: number | null;
  readonly passwordHash: string | null;
  readonly createdAt: number;
}

/** A name an account gave up, and when. */
export interface FormerName {
  readonly old: string;
  readonly until: number;
}

/** An account that had a name before, with its name now. */
export interface FormerHolder extends FormerName {
  readonly id: string;
  readonly name: string;
}

export interface NewAccount {
  readonly name: string;
  readonly terms: number;
  readonly passwordHash: string | null;
}

export type RenameOutcome =
  | { readonly done: true; readonly account: AccountRow }
  /** `gone` when the account was deleted meanwhile. */
  | { readonly done: false; readonly reason: 'taken' | 'gone' }
  | { readonly done: false; readonly reason: 'tooSoon'; readonly availableAt: number };

const COLUMNS = `id, name, name_key AS nameKey, renamed_at AS renamedAt, password_hash AS passwordHash,
  created_at AS createdAt`;

/** The accounts in the database. Methods that write after a slow step, such as a password hash, repeat
 *  what they relied on in their own statement, so a change made meanwhile wins. */
export class AccountStore {
  constructor(
    private readonly database: Database,
    /** Epoch milliseconds. */
    private readonly now: () => number,
    /** Told of every deletion; null keeps no list of them. */
    private readonly deleted: Pick<DeletedAccounts, 'add'> | null = null,
  ) {}

  byId(id: string): AccountRow | null {
    const sql = `SELECT ${COLUMNS} FROM accounts WHERE id = ? AND deleted_at IS NULL`;
    return this.database.get<AccountRow>(sql, id) ?? null;
  }

  /** The account that holds the name or one that looks like it. */
  byName(name: string): AccountRow | null {
    const sql = `SELECT ${COLUMNS} FROM accounts WHERE name_key = ?`;
    return this.database.get<AccountRow>(sql, accountNameKey(name)) ?? null;
  }

  /** The account that confirmed the address, as `emailAddress` writes it. */
  byEmail(address: string): AccountRow | null {
    const sql = `SELECT ${COLUMNS} FROM accounts
      WHERE id = (SELECT account_id FROM account_emails WHERE address = ?)`;
    return this.database.get<AccountRow>(sql, address) ?? null;
  }

  /** Who else had the name before, or one that looks like it, the latest first. `except` is passed over. */
  formerlyCalled(name: string, except: string | null): readonly FormerHolder[] {
    return this.database.all<FormerHolder>(
      `SELECT accounts.id, accounts.name, name_history.name AS old, max(replaced_at) AS until
       FROM name_history JOIN accounts ON accounts.id = account_id
       WHERE name_history.name_key = ? AND accounts.id IS NOT ? GROUP BY accounts.id ORDER BY until DESC`,
      accountNameKey(name),
      except,
    );
  }

  /** The names the account gave up, the latest first. */
  formerNames(id: string): readonly FormerName[] {
    const sql =
      'SELECT name AS old, replaced_at AS until FROM name_history WHERE account_id = ? ORDER BY replaced_at DESC';
    return this.database.all<FormerName>(sql, id);
  }

  /** Whether the id is of an account that was deleted. */
  isDeleted(id: string): boolean {
    const sql = 'SELECT id FROM accounts WHERE id = ? AND deleted_at IS NOT NULL';
    return this.database.get(sql, id) !== undefined;
  }

  /** Whether the account `id`, or a new one, may take the name: nobody holds it or gave it up lately. */
  isFree(name: string, id: string | null = null): boolean {
    const key = accountNameKey(name);
    const now = this.now();
    const claim = this.database.get(
      `SELECT id FROM accounts WHERE name_key = ? AND id IS NOT ?
       UNION ALL
       SELECT account_id FROM name_history
       WHERE name_key = ? AND account_id IS NOT ? AND replaced_at > ? AND replaced_at <= ?`,
      key,
      id,
      key,
      id,
      now - RENAME_INTERVAL_MS,
      now,
    );
    return claim === undefined;
  }

  /** The new account, or null when its name is taken. */
  create({ name, terms, passwordHash }: NewAccount): AccountRow | null {
    return this.database.transaction(() => {
      if (!this.isFree(name)) return null;
      const id = newId();
      this.database.run(
        `INSERT INTO accounts (id, name, name_key, password_hash, terms, created_at)
         VALUES (?, ?, ?, ?, ?, ?)`,
        id,
        name,
        accountNameKey(name),
        passwordHash,
        terms,
        this.now(),
      );
      return this.byId(id);
    });
  }

  /** Gives the account a name `checkAccountName` passed; its own name again changes nothing. */
  rename(id: string, name: string): RenameOutcome {
    return this.database.transaction(() => {
      const account = this.byId(id);
      if (account === null) return { done: false, reason: 'gone' };
      if (name === account.name) return { done: true, account };
      const now = this.now();
      const since = account.renamedAt === null ? RENAME_INTERVAL_MS : now - account.renamedAt;
      // A rename in the future was made by a clock since put right; it must not lock the name for years.
      if (since >= 0 && since < RENAME_INTERVAL_MS) {
        return { done: false, reason: 'tooSoon', availableAt: now - since + RENAME_INTERVAL_MS };
      }
      if (!this.isFree(name, id)) return { done: false, reason: 'taken' };
      this.database.run(
        'INSERT INTO name_history (account_id, name, name_key, replaced_at) VALUES (?, ?, ?, ?)',
        id,
        account.name,
        account.nameKey,
        now,
      );
      const nameKey = accountNameKey(name);
      const sql = 'UPDATE accounts SET name = ?, name_key = ?, renamed_at = ? WHERE id = ?';
      this.database.run(sql, name, nameKey, now, id);
      return { done: true, account: { ...account, name, nameKey, renamedAt: now } };
    });
  }

  /** Lets the account be renamed at once, however lately it was. */
  endRenameWait(id: string): void {
    this.database.run('UPDATE accounts SET renamed_at = NULL WHERE id = ?', id);
  }

  /** Replaces the password `account` was read with; false when somebody changed it meanwhile. */
  setPassword(account: AccountRow, passwordHash: string): boolean {
    const sql =
      'UPDATE accounts SET password_hash = ? WHERE id = ? AND deleted_at IS NULL AND password_hash IS ?';
    return this.database.run(sql, passwordHash, account.id, account.passwordHash) > 0;
  }

  /** Sets the password of an account whose owner proved who they are without the old one. */
  resetPassword(id: string, passwordHash: string): boolean {
    const sql = 'UPDATE accounts SET password_hash = ? WHERE id = ? AND deleted_at IS NULL';
    return this.database.run(sql, passwordHash, id) > 0;
  }

  /** Erases everything about the person, in the file too; the bare id stays for the matches that name it.
   *  False when there is no such account, or none any more. */
  erase(id: string): boolean {
    return this.database.transaction(() => {
      this.database.run('DELETE FROM sessions WHERE account_id = ?', id);
      this.database.run('DELETE FROM outside_logins WHERE account_id = ?', id);
      this.database.run('DELETE FROM account_emails WHERE account_id = ?', id);
      this.database.run('DELETE FROM former_emails WHERE account_id = ?', id);
      this.database.run('DELETE FROM name_history WHERE account_id = ?', id);
      const erased = this.database.run(
        `UPDATE accounts SET name = NULL, name_key = NULL, renamed_at = NULL, password_hash = NULL,
           terms = NULL, created_at = NULL, deleted_at = ?
         WHERE id = ? AND deleted_at IS NULL`,
        this.now(),
        id,
      );
      if (erased === 0) return false;
      this.database.afterCommit(() => this.deleted?.add([id]));
      this.database.checkpoint();
      return true;
    });
  }
}
