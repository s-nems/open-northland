import type { OutsideLogin } from '@open-northland/data';
import type { Database } from '../../db/database.js';

/** Which person at another service signs in to which account. */
export class OutsideLoginStore {
  constructor(
    private readonly database: Database,
    /** Epoch milliseconds. */
    private readonly now: () => number,
  ) {}

  /** The id of the account the person signs in to, or null. */
  holder(provider: OutsideLogin, subject: string): string | null {
    const sql = 'SELECT account_id AS id FROM outside_logins WHERE provider = ? AND subject = ?';
    return this.database.get<{ id: string }>(sql, provider, subject)?.id ?? null;
  }

  of(accountId: string): OutsideLogin[] {
    const sql = 'SELECT provider FROM outside_logins WHERE account_id = ? ORDER BY provider';
    return this.database.all<{ provider: OutsideLogin }>(sql, accountId).map(({ provider }) => provider);
  }

  /** Lets the person sign in to the account. Returns why not, or null when done. */
  add(accountId: string, provider: OutsideLogin, subject: string): 'loginTaken' | 'loginExists' | null {
    return this.database.transaction(() => {
      if (this.of(accountId).includes(provider)) return 'loginExists';
      if (this.holder(provider, subject) !== null) return 'loginTaken';
      this.database.run(
        'INSERT INTO outside_logins (provider, subject, account_id, created_at) VALUES (?, ?, ?, ?)',
        provider,
        subject,
        accountId,
        this.now(),
      );
      return null;
    });
  }

  remove(accountId: string, provider: OutsideLogin): void {
    const sql = 'DELETE FROM outside_logins WHERE account_id = ? AND provider = ?';
    this.database.run(sql, accountId, provider);
  }

  removeAll(accountId: string): void {
    this.database.run('DELETE FROM outside_logins WHERE account_id = ?', accountId);
  }
}
