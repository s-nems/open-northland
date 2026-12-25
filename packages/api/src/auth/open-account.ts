import type { IncomingMessage } from 'node:http';
import type { SessionTransport } from '@open-northland/data';
import { type JsonAnswer, OK } from '../http/json-routes.js';
import type { AccountRow } from './accounts.js';
import type { Auth } from './auth.js';
import { accountRefused } from './refusals.js';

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
  /** The client's, for the limit of new accounts. */
  readonly address: string;
}

/** Makes an account and signs its owner in. `join` adds the way in that belongs to it; when it throws,
 *  nothing was made. */
export function openAccount(
  auth: Auth,
  request: IncomingMessage,
  { name, passwordHash, transport, address }: Newcomer,
  join: (account: AccountRow) => void,
): JsonAnswer {
  const giveBack = auth.limits.newAccount(address);
  try {
    const signedIn = auth.database.transaction(() => {
      const account = auth.accounts.create({ name, terms: TERMS_VERSION, passwordHash });
      if (account === null) throw accountRefused({ error: 'nameTaken' });
      join(account);
      return auth.signIn(request, account, transport);
    });
    auth.log('account created', { account: signedIn.body.account.id });
    return { status: OK, body: signedIn.body, headers: signedIn.headers };
  } catch (error) {
    giveBack();
    throw error;
  }
}
