import type { SessionTransport } from '@open-northland/data';
import type { Database } from '../../db/database.js';
import { MailedCodes } from './codes.js';

/** What a reset was asked for: the account that confirmed the address, or null for an address nobody has,
 *  which is treated the same up to the end. */
export type Reset = { readonly accountId: string; readonly address: string } | null;

/** An account that is made once its code comes back, or null for an address that has one already, which is
 *  treated the same up to the end. */
export type SignUp = {
  readonly name: string;
  readonly email: string;
  readonly passwordHash: string;
  readonly transport: SessionTransport;
} | null;

/**
 * The confirmed addresses of the accounts, and the mailed codes that wait to come back. The database holds
 * only confirmed ones, so a mistyped address of a stranger is never stored. They are kept readable: a key to
 * encrypt them would lie beside the database on the same server, and copies of the file, which hold password
 * hashes too, are to be encrypted whole.
 */
export class AccountEmails {
  /** The code for an address an account is about to have, by the account. */
  readonly waiting: MailedCodes<string>;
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

  /** Stores the address its owner confirmed, in place of any before, which goes from the file too; false when
   *  another account has it. */
  confirm(accountId: string, address: string): boolean {
    return this.database.transaction(() => {
      const holder = this.holder(address);
      if (holder !== null) return holder === accountId;
      this.database.run(
        `INSERT INTO account_emails (account_id, address, confirmed_at) VALUES (?, ?, ?)
         ON CONFLICT (account_id) DO UPDATE SET address = excluded.address, confirmed_at = excluded.confirmed_at`,
        accountId,
        address,
        this.now(),
      );
      this.database.checkpoint();
      return true;
    });
  }
}

/** The address as its owner's game shows it: enough to know it again, not to read it. */
export function maskedAddress(address: string | null): string | null {
  return address === null ? null : address.replace(/^(.)[^@]*/, '$1***');
}
