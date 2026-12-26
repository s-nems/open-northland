import { FORMER_EMAIL_DAYS, type Language, type SessionTransport } from '@open-northland/data';
import type { Database } from '../../db/database.js';
import { MailedCodes } from './codes.js';

const FORMER_EMAIL_MS = FORMER_EMAIL_DAYS * 24 * 60 * 60_000;

/** An address and the language its reader gets mails in. */
export interface Mailbox {
  readonly address: string;
  readonly language: Language;
}

/** What a reset was asked for: the account the address leads to, or null where no mail went out, as for an
 *  address nobody has, which is treated the same up to the end. */
export type Reset = (Mailbox & { readonly accountId: string }) | null;

/** An account that is made once its code comes back. */
export interface SignUp {
  readonly name: string;
  readonly mailbox: Mailbox;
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
  readonly waiting: MailedCodes<Mailbox>;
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

  of(accountId: string): Mailbox | null {
    const sql = 'SELECT address, language FROM account_emails WHERE account_id = ?';
    return this.database.get<Mailbox>(sql, accountId) ?? null;
  }

  /** The id of the account that confirmed the address, or null. */
  holder(address: string): string | null {
    const sql = 'SELECT account_id AS id FROM account_emails WHERE address = ?';
    return this.database.get<{ id: string }>(sql, address)?.id ?? null;
  }

  /** The id of the account whose password the reader of the address may set anew, or null: its holder, else the
   *  account it still leads back to. So a thief who changes the address gains nothing by it. */
  resettable(address: string): string | null {
    const sql = `SELECT account_id AS id FROM former_emails WHERE address = ? AND replaced_at > ?
                 ORDER BY replaced_at DESC LIMIT 1`;
    const former = () => this.database.get<{ id: string }>(sql, address, this.now() - FORMER_EMAIL_MS)?.id;
    return this.holder(address) ?? former() ?? null;
  }

  /** Deletes the former addresses that lead back no more. */
  forgetFormer(): void {
    const sql = 'DELETE FROM former_emails WHERE replaced_at <= ?';
    if (this.database.run(sql, this.now() - FORMER_EMAIL_MS) > 0) this.database.checkpoint();
  }

  /** Stores the address its reader confirmed. The one before leads to the account for some days more, unless an
   *  older one still does: whatever came after that may be a thief's and never leads back. When the older one
   *  itself comes back, no other does. False when another account has the address. */
  confirm(accountId: string, { address, language }: Mailbox): boolean {
    return this.database.transaction(() => {
      const holder = this.holder(address);
      if (holder !== null) return holder === accountId;
      const now = this.now();
      this.forgetFormer();
      const older = this.database.get<{ address: string }>(
        'SELECT address FROM former_emails WHERE account_id = ?',
        accountId,
      );
      if (older === undefined) {
        this.database.run(
          `INSERT INTO former_emails (account_id, address, replaced_at)
           SELECT account_id, address, ? FROM account_emails WHERE account_id = ?`,
          now,
          accountId,
        );
      } else if (older.address === address) {
        this.database.run('DELETE FROM former_emails WHERE account_id = ?', accountId);
      }
      this.database.run(
        `INSERT INTO account_emails (account_id, address, language, confirmed_at) VALUES (?, ?, ?, ?)
         ON CONFLICT (account_id) DO UPDATE SET address = excluded.address, language = excluded.language,
           confirmed_at = excluded.confirmed_at`,
        accountId,
        address,
        language,
        now,
      );
      this.database.checkpoint();
      return true;
    });
  }
}

/** The address as its owner's game shows it: enough to know it again, not to read it. */
export function maskedAddress(mailbox: Mailbox | null): string | null {
  return mailbox === null ? null : mailbox.address.replace(/^(.)[^@]*/, '$1***');
}
