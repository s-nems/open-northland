import type { Account } from '@open-northland/data';
import type { Database } from '../../db/database.js';
import { MailedCodes } from './codes.js';

/** What a reset was asked for: the account that confirmed the address, or null for an address nobody has,
 *  which is treated the same up to the end. */
export type Reset = { readonly accountId: string; readonly address: string } | null;

/**
 * The addresses accounts are recovered through. The database holds only confirmed ones, so a mistyped
 * address of a stranger is never stored. They are kept readable: a key to encrypt them would lie beside
 * the database on the same server, and copies of the file, which hold password hashes too, are to be
 * encrypted whole.
 */
export class RecoveryEmails {
  /** The code for an address an account is about to have, by the account. */
  readonly waiting: MailedCodes<string>;
  /** The code of a reset, by the random text its asker got. So nobody can use up the tries of another, and
   *  a code told to a stranger is worth nothing without having asked for it. */
  readonly resets: MailedCodes<Reset>;

  constructor(
    private readonly database: Database,
    /** Epoch milliseconds. */
    private readonly now: () => number,
    /** A clock that never goes back, in milliseconds. */
    steadyNow: () => number,
  ) {
    this.waiting = new MailedCodes(steadyNow);
    this.resets = new MailedCodes(steadyNow);
  }

  of(accountId: string): string | null {
    const sql = 'SELECT address FROM recovery_emails WHERE account_id = ?';
    return this.database.get<{ address: string }>(sql, accountId)?.address ?? null;
  }

  /** The id of the account that confirmed the address, or null. */
  holder(address: string): string | null {
    const sql = 'SELECT account_id AS id FROM recovery_emails WHERE address = ?';
    return this.database.get<{ id: string }>(sql, address)?.id ?? null;
  }

  /** Stores the address its owner confirmed, in place of any before; false when another account has it. */
  confirm(accountId: string, address: string): boolean {
    const stored = this.database.transaction(() => {
      const holder = this.holder(address);
      if (holder !== null) return holder === accountId;
      this.database.run(
        `INSERT INTO recovery_emails (account_id, address, confirmed_at) VALUES (?, ?, ?)
         ON CONFLICT (account_id) DO UPDATE SET address = excluded.address, confirmed_at = excluded.confirmed_at`,
        accountId,
        address,
        this.now(),
      );
      return true;
    });
    this.database.checkpoint();
    return stored;
  }

  /** Forgets the account's address, in the file too, and one that waits. */
  remove(accountId: string): void {
    this.forget(accountId);
    this.database.checkpoint();
  }

  /** The same as part of a transaction, whose caller brings it to the file. */
  forget(accountId: string): void {
    this.waiting.spend(accountId);
    this.database.run('DELETE FROM recovery_emails WHERE account_id = ?', accountId);
  }

  /** The address as its owner's game shows it: enough to know it again, not to read it. */
  view(accountId: string): Account['email'] {
    const confirmed = this.of(accountId);
    const address = confirmed ?? this.waiting.subject(accountId);
    return address === null ? null : { masked: masked(address), confirmed: confirmed !== null };
  }
}

function masked(address: string): string {
  return address.replace(/^(.)[^@]*/, '$1***');
}
