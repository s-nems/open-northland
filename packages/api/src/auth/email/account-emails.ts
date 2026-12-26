import { FORMER_EMAIL_DAYS, type Language, type SessionTransport } from '@open-northland/data';
import type { Database } from '../../db/database.js';
import { MailedCodes } from './codes.js';

const FORMER_EMAIL_MS = FORMER_EMAIL_DAYS * 24 * 60 * 60_000;

/** What a reset was asked for: the account the address leads to, or null for an address nobody has, which is
 *  treated the same up to the end. */
export type Reset = { readonly accountId: string; readonly address: string } | null;

/** An address an account is about to have, and the language to tell the one before of it. */
export interface NextEmail {
  readonly address: string;
  readonly language: Language;
}

/** An account that is made once its code comes back. */
export interface SignUp {
  readonly name: string;
  readonly email: string;
  readonly passwordHash: string;
  readonly transport: SessionTransport;
}

/**
 * The confirmed addresses of the accounts, and the mailed codes that wait to come back. The database holds
 * only confirmed ones, so a mistyped address of a stranger is never stored. They are kept readable: a key to
 * encrypt them would lie beside the database on the same server, and copies of the file, which hold password
 * hashes too, are to be encrypted whole.
 */
export class AccountEmails {
  /** The code for an address an account is about to have, by the account. */
  readonly waiting: MailedCodes<NextEmail>;
  /** The code of a reset, by the random text its asker got. So nobody can use up the tries of another, and
   *  a code told to a stranger is worth nothing without having asked for it. */
  readonly resets: MailedCodes<Reset>;
  /** The code of a new account, by such a text as well. Its name is not held for it. */
  readonly signUps: MailedCodes<SignUp>;

  constructor(
    private readonly database: Database,
    /** Epoch milliseconds. */
    private readonly now: () => number,
    /** A clock that never goes back, in milliseconds. */
    steadyNow: () => number,
  ) {
    this.waiting = new MailedCodes(steadyNow);
    this.resets = new MailedCodes(steadyNow);
    this.signUps = new MailedCodes(steadyNow);
  }

  of(accountId: string): string | null {
    const sql = 'SELECT address FROM account_emails WHERE account_id = ?';
    return this.database.get<{ address: string }>(sql, accountId)?.address ?? null;
  }

  /** The id of the account that confirmed the address, or null. */
  holder(address: string): string | null {
    const sql = 'SELECT account_id AS id FROM account_emails WHERE address = ?';
    return this.database.get<{ id: string }>(sql, address)?.id ?? null;
  }

  /** The id of the account whose password the reader of the address may set anew, or null: its holder, else the
   *  account that had it until lately. So a thief who changes the address gains nothing by it. */
  resettable(address: string): string | null {
    const sql = `SELECT account_id AS id FROM former_emails WHERE address = ? AND replaced_at > ?
                 ORDER BY replaced_at DESC LIMIT 1`;
    const former = () => this.database.get<{ id: string }>(sql, address, this.now() - FORMER_EMAIL_MS)?.id;
    return this.holder(address) ?? former() ?? null;
  }

  /** Gives the account the address its reset came by again. The ways back by those it had later end, as they may be
   *  a thief's; earlier ones stay. */
  restore(accountId: string, address: string): void {
    this.database.transaction(() => {
      if (this.holder(address) === accountId) return;
      this.database.run(
        `DELETE FROM former_emails WHERE account_id = ? AND replaced_at >=
           (SELECT replaced_at FROM former_emails WHERE account_id = ? AND address = ?)`,
        accountId,
        accountId,
        address,
      );
      this.store(accountId, address);
    });
  }

  /** Stores the address its owner confirmed. The one before leads to the account for some days more. False when
   *  another account has it. */
  confirm(accountId: string, address: string): boolean {
    return this.database.transaction(() => {
      const holder = this.holder(address);
      if (holder !== null) return holder === accountId;
      const now = this.now();
      this.database.run('DELETE FROM former_emails WHERE replaced_at <= ?', now - FORMER_EMAIL_MS);
      this.database.run(
        `INSERT OR REPLACE INTO former_emails (account_id, address, replaced_at)
         SELECT account_id, address, ? FROM account_emails WHERE account_id = ?`,
        now,
        accountId,
      );
      this.store(accountId, address);
      return true;
    });
  }

  private store(accountId: string, address: string): void {
    this.database.run(
      `INSERT INTO account_emails (account_id, address, confirmed_at) VALUES (?, ?, ?)
       ON CONFLICT (account_id) DO UPDATE SET address = excluded.address, confirmed_at = excluded.confirmed_at`,
      accountId,
      address,
      this.now(),
    );
    this.database.checkpoint();
  }
}

/** The address as its owner's game shows it: enough to know it again, not to read it. */
export function maskedAddress(address: string | null): string | null {
  return address === null ? null : address.replace(/^(.)[^@]*/, '$1***');
}
