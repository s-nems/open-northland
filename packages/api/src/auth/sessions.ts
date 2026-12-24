import type { SessionTransport } from '@open-northland/data';
import type { Database } from '../db/database.js';
import { newId, newToken, tokenHash } from './secrets.js';

const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;
/** A session ends when nobody used it for this long. */
export const SESSION_LIFETIME_MS = 180 * DAY_MS;
/** How stale `last_seen_at` may get, so reading a session is seldom a write. */
const SEEN_PRECISION_MS = HOUR_MS;
/** Sign-ins kept for one account; the ones unused longest end first. */
const MAX_SESSIONS = 20;

export type Role = 'player' | 'admin';

/** Who a request comes from. */
export interface Session {
  readonly id: string;
  readonly accountId: string;
  readonly name: string;
  readonly role: Role;
  readonly transport: SessionTransport;
  readonly createdAt: number;
}

export interface ListedSession {
  readonly id: string;
  readonly transport: SessionTransport;
  readonly createdAt: number;
  readonly lastSeenAt: number;
}

export class SessionStore {
  constructor(
    private readonly database: Database,
    /** Epoch milliseconds. A clock set back keeps sessions alive; it never ends one early. */
    private readonly now: () => number,
  ) {}

  /** Starts a session under a new token and returns the token, which is not kept. */
  start(accountId: string, transport: SessionTransport): string {
    const token = newToken();
    const id = newId();
    const now = this.now();
    this.database.transaction(() => {
      this.database.run('DELETE FROM sessions WHERE last_seen_at <= ?', now - SESSION_LIFETIME_MS);
      this.database.run(
        `INSERT INTO sessions (id, token_hash, account_id, transport, created_at, last_seen_at)
         VALUES (?, ?, ?, ?, ?, ?)`,
        id,
        tokenHash(token),
        accountId,
        transport,
        now,
        now,
      );
      this.database.run(
        // The new one stays whatever the times say, for a clock that went back.
        `DELETE FROM sessions WHERE account_id = ? AND id NOT IN (
           SELECT id FROM sessions WHERE account_id = ? ORDER BY id = ? DESC, last_seen_at DESC LIMIT ?
         )`,
        accountId,
        accountId,
        id,
        MAX_SESSIONS,
      );
    });
    return token;
  }

  /** The live session `token` belongs to; using it moves its end. */
  find(token: string): Session | null {
    const hash = tokenHash(token);
    if (hash === null) return null;
    const now = this.now();
    const found = this.database.get<Session & { lastSeenAt: number }>(
      `SELECT sessions.id, account_id AS accountId, name, role, transport,
              sessions.created_at AS createdAt, last_seen_at AS lastSeenAt
       FROM sessions JOIN accounts ON accounts.id = account_id
       WHERE token_hash = ? AND last_seen_at > ? AND deleted_at IS NULL`,
      hash,
      now - SESSION_LIFETIME_MS,
    );
    if (found === undefined) return null;
    const { lastSeenAt, ...session } = found;
    // Also when the clock went back, or the session would outlive its time by the difference.
    if (Math.abs(now - lastSeenAt) >= SEEN_PRECISION_MS) {
      this.database.run('UPDATE sessions SET last_seen_at = ? WHERE id = ?', now, session.id);
    }
    return session;
  }

  list(accountId: string): ListedSession[] {
    return this.database.all<ListedSession>(
      `SELECT id, transport, created_at AS createdAt, last_seen_at AS lastSeenAt
       FROM sessions WHERE account_id = ? AND last_seen_at > ? ORDER BY last_seen_at DESC, created_at DESC`,
      accountId,
      this.now() - SESSION_LIFETIME_MS,
    );
  }

  has(accountId: string, id: string): boolean {
    return this.list(accountId).some((session) => session.id === id);
  }

  /** Ends one session of the account; whether there was one. */
  end(accountId: string, id: string): boolean {
    return this.database.run('DELETE FROM sessions WHERE account_id = ? AND id = ?', accountId, id) > 0;
  }

  /** Ends the session of a token, if it has one. */
  endToken(token: string): void {
    const hash = tokenHash(token);
    if (hash !== null) this.database.run('DELETE FROM sessions WHERE token_hash = ?', hash);
  }

  /** Ends every session of the account but `keptId`. */
  endOthers(accountId: string, keptId: string | null): void {
    this.database.run('DELETE FROM sessions WHERE account_id = ? AND id IS NOT ?', accountId, keptId);
  }
}
