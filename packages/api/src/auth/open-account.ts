import type { IncomingMessage } from 'node:http';
import type { NewCodeAnswer, SessionTransport } from '@open-northland/data';
import { type JsonAnswer, OK } from '../http/json-routes.js';
import type { AccountRow } from './accounts.js';
import type { Auth } from './auth.js';
import { accountRefused } from './refusals.js';
import { newRecoveryCode, recoveryHash } from './secrets.js';

/** The version of the terms and the privacy note a new account accepts. */
export const TERMS_VERSION = 1;

/** The name of a new account, checked before any step that is slow or counted. */
export function newAccountName(auth: Auth, raw: string, terms: number | undefined): string {
  const name = auth.allowedName(raw);
  if (terms !== TERMS_VERSION) throw accountRefused({ error: 'termsRequired' });
  if (!auth.accounts.isFree(name)) throw accountRefused({ error: 'nameTaken' });
  return name;
}

export interface Newcomer {
  readonly name: string;
  readonly passwordHash: string | null;
  readonly transport: SessionTransport;
}

/** Makes an account, signs its owner in and shows the recovery code. `join` adds what belongs to the
 *  account; when it throws, nothing was made. */
export function openAccount(
  auth: Auth,
  request: IncomingMessage,
  { name, passwordHash, transport }: Newcomer,
  join: (account: AccountRow) => void = () => undefined,
): JsonAnswer {
  const recoveryCode = newRecoveryCode();
  const signedIn = auth.database.transaction(() => {
    const code = recoveryHash(recoveryCode);
    const account = auth.accounts.create({ name, terms: TERMS_VERSION, passwordHash, recoveryHash: code });
    if (account === null) throw accountRefused({ error: 'nameTaken' });
    join(account);
    return auth.signIn(request, account, transport);
  });
  auth.log('account created', { account: signedIn.body.account.id });
  const body: NewCodeAnswer = { ...signedIn.body, recoveryCode };
  return { status: OK, body, headers: signedIn.headers };
}
