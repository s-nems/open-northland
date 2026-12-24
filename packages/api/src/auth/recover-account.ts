import type { IncomingMessage } from 'node:http';
import type { NewCodeAnswer, SessionTransport } from '@open-northland/data';
import { type JsonAnswer, OK } from '../http/json-routes.js';
import type { AccountRow } from './accounts.js';
import type { Auth } from './auth.js';
import { newRecoveryCode, recoveryHash } from './secrets.js';

/**
 * Gives an account back to who proved it theirs without its password: ends every session, signs them in
 * and shows a new recovery code. `change` writes the new password and code; it returns false, and nothing
 * happens, when the proof was used up while the password was hashed. Then the answer is null.
 */
export async function recoverAccount(
  auth: Auth,
  request: IncomingMessage,
  account: AccountRow,
  { password, transport }: { readonly password: string; readonly transport: SessionTransport },
  change: (passwordHash: string, recoveryHash: Uint8Array) => boolean,
): Promise<JsonAnswer | null> {
  const passwordHash = await auth.hash(password);
  const recoveryCode = newRecoveryCode();
  const signedIn = auth.database.transaction(() => {
    if (!change(passwordHash, recoveryHash(recoveryCode))) return null;
    auth.sessions.endOthers(account.id, null);
    const current = auth.accounts.byId(account.id);
    return current === null ? null : auth.signIn(request, current, transport);
  });
  if (signedIn === null) return null;
  auth.log('account recovered', { account: account.id });
  const body: NewCodeAnswer = { ...signedIn.body, recoveryCode };
  return { status: OK, body, headers: signedIn.headers };
}
