import type { Database } from '../db/database.js';
import type { DeletedAccounts } from './deleted-accounts.js';
import { accountNameKey } from './name-key.js';
import { newId } from './secrets.js';

const DAY_MS = 86_400_000;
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
  readonly recoveryHash: Uint8Array | null;
  readonly createdAt: number;
}

export interface NewAccount {
  readonly name: string;
  readonly terms: number;
  readonly passwordHash: string | null;
  readonly recoveryHash: Uint8Array | null;
}

export type RenameOutcome =
  | { readonly done: true; readonly account: AccountRow }
  /** `gone` when the account was deleted meanwhile. */
  | { readonly done: false; readonly reason: 'taken' | 'gone' }
  | { readonly done: false; readonly reason: 'tooSoon'; readonly availableAt: number };

const COLUMNS = `id, name, name_key AS nameKey, renamed_at AS renamedAt, password_hash AS passwordHash,
  recovery_hash AS recoveryHash, created_at AS createdAt`;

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
  create({ name, terms, passwordHash, recoveryHash }: NewAccount): AccountRow | null {
    return this.database.transaction(() => {
      if (!this.isFree(name)) return null;
      const id = newId();
      this.database.run(
        `INSERT INTO accounts (id, name, name_key, password_hash, recovery_hash, terms, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        id,
        name,
        accountNameKey(name),
        passwordHash,
        recoveryHash,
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

  /** Replaces the password `account` was read with; false when somebody changed it meanwhile. */
  setPassword(account: AccountRow, passwordHash: string): boolean {
    const sql =
      'UPDATE accounts SET password_hash = ? WHERE id = ? AND deleted_at IS NULL AND password_hash IS ?';
    return this.database.run(sql, passwordHash, account.id, account.passwordHash) > 0;
  }

  /** Sets a new password and recovery code in exchange for the old code, which works once. */
  recover(account: AccountRow, passwordHash: string, recoveryHash: Uint8Array): boolean {
    const sql = 'UPDATE accounts SET password_hash = ?, recovery_hash = ? WHERE id = ? AND recovery_hash = ?';
    return this.database.run(sql, passwordHash, recoveryHash, account.id, account.recoveryHash) > 0;
  }

  /** Sets both for an account that proved itself another way. */
  resetAccess(id: string, passwordHash: string, recoveryHash: Uint8Array): boolean {
    const sql =
      'UPDATE accounts SET password_hash = ?, recovery_hash = ? WHERE id = ? AND deleted_at IS NULL';
    return this.database.run(sql, passwordHash, recoveryHash, id) > 0;
  }

  setRecoveryHash(id: string, recoveryHash: Uint8Array): void {
    const sql = 'UPDATE accounts SET recovery_hash = ? WHERE id = ? AND deleted_at IS NULL';
    this.database.run(sql, recoveryHash, id);
  }

  /** Erases everything about the person, in the file too; the bare id stays for the matches that name it.
   *  False when there is no such account, or none any more. */
  erase(id: string): boolean {
    return this.database.transaction(() => {
      this.database.run('DELETE FROM sessions WHERE account_id = ?', id);
      this.database.run('DELETE FROM outside_logins WHERE account_id = ?', id);
      this.database.run('DELETE FROM recovery_emails WHERE account_id = ?', id);
      this.database.run('DELETE FROM name_history WHERE account_id = ?', id);
      const erased = this.database.run(
        `UPDATE accounts SET name = NULL, name_key = NULL, renamed_at = NULL, role = 'player',
           password_hash = NULL, recovery_hash = NULL, terms = NULL, created_at = NULL, deleted_at = ?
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
