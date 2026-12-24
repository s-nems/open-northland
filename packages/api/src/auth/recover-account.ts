import type { IncomingMessage } from 'node:http';
import type { NewCodeAnswer, SessionTransport } from '@open-northland/data';
import { type JsonAnswer, OK } from '../http/json-routes.js';
import type { AccountRow } from './accounts.js';
import type { Auth } from './auth.js';
import { newRecoveryCode, recoveryHash } from './secrets.js';

export interface Recovery {
  readonly password: string;
  readonly transport: SessionTransport;
  /** Whether the recovery address stays, for who proved to read its mail. */
  readonly keepsEmail: boolean;
}

/**
 * Gives an account back to who proved it theirs without its password: ends every session and every other way
 * in, which a thief may have added, signs them in and shows a new recovery code. `change` writes the new
 * password and code; it returns false, and nothing happens, when the proof was used up while the password was
 * hashed. Then the answer is null.
 */
export async function recoverAccount(
  auth: Auth,
  request: IncomingMessage,
  account: AccountRow,
  { password, transport, keepsEmail }: Recovery,
  change: (passwordHash: string, recoveryHash: Uint8Array) => boolean,
): Promise<JsonAnswer | null> {
  const passwordHash = await auth.hash(password);
  const recoveryCode = newRecoveryCode();
  const signedIn = auth.database.transaction(() => {
    if (!change(passwordHash, recoveryHash(recoveryCode))) return null;
    auth.sessions.endOthers(account.id, null);
    auth.outsideLogins.removeAll(account.id);
    if (!keepsEmail) auth.emails.forget(account.id);
    const current = auth.accounts.byId(account.id);
    return current === null ? null : auth.signIn(request, current, transport);
  });
  if (signedIn === null) return null;
  auth.database.checkpoint();
  auth.log('account recovered', { account: account.id });
  const body: NewCodeAnswer = { ...signedIn.body, recoveryCode };
  return { status: OK, body, headers: signedIn.headers };
}
