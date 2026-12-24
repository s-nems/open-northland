import { randomBytes, timingSafeEqual } from 'node:crypto';
import {
  type AuthFeatures,
  checkAccountName,
  LoginRequest,
  type NewCodeAnswer,
  RecoverRequest,
  RegisterRequest,
} from '@open-northland/data';
import { bodyRoute, type JsonRoute, NO_CONTENT, OK, plainRoute } from '../http/json-routes.js';
import type { Auth } from './auth.js';
import { accountRefused, refuseBadPassword } from './refusals.js';
import { newRecoveryCode, recoveryHash } from './secrets.js';

/** The version of the terms and the privacy note a new account accepts. */
const TERMS_VERSION = 1;
const RECOVERY_HASH_BYTES = 32;

/** The ways to become signed in with a password, and out of it. */
export function signInRoutes(auth: Auth): readonly JsonRoute[] {
  return [
    plainRoute('GET', /^\/v1\/auth\/features$/, () => {
      const body: AuthFeatures = { google: false, discord: false, email: false, terms: TERMS_VERSION };
      return { status: OK, body };
    }),

    bodyRoute('POST', /^\/v1\/auth\/register$/, RegisterRequest, async ({ request, body, address }) => {
      auth.limits.request(address);
      const name = auth.allowedName(body.name);
      refuseBadPassword(body.password, name);
      if (body.terms !== TERMS_VERSION) throw accountRefused({ error: 'termsRequired' });
      if (auth.accounts.byName(name) !== null) throw accountRefused({ error: 'nameTaken' });
      const giveBack = auth.limits.newAccount(address);
      const passwordHash = await auth.hash(body.password);
      const recoveryCode = newRecoveryCode();
      const signedIn = auth.database.transaction(() => {
        const account = auth.accounts.create({
          name,
          terms: TERMS_VERSION,
          passwordHash,
          recoveryHash: recoveryHash(recoveryCode),
        });
        return account === null ? null : auth.signIn(request, account, body.transport);
      });
      if (signedIn === null) {
        giveBack();
        throw accountRefused({ error: 'nameTaken' });
      }
      auth.log('account created', { account: signedIn.body.account.id });
      const answer: NewCodeAnswer = { ...signedIn.body, recoveryCode };
      return { status: OK, body: answer, headers: signedIn.headers };
    }),

    bodyRoute('POST', /^\/v1\/auth\/login$/, LoginRequest, async ({ request, body, address }) => {
      auth.limits.request(address);
      const checked = checkAccountName(body.name);
      const name = checked.ok ? checked.name : null;
      const giveBack = auth.limits.signIn(address, name);
      const account = name === null ? null : auth.accounts.byName(name);
      const right = await auth.verify(body.password, account?.passwordHash ?? null);
      // Read again: the hash took a while and the password may have changed since.
      const current = right && account !== null ? auth.accounts.byId(account.id) : null;
      if (current === null || current.passwordHash !== account?.passwordHash) {
        throw accountRefused({ error: 'wrongCredentials' });
      }
      giveBack();
      const signedIn = auth.signIn(request, current, body.transport);
      await auth.refreshHash(current, body.password);
      return { status: OK, body: signedIn.body, headers: signedIn.headers };
    }),

    plainRoute('POST', /^\/v1\/auth\/logout$/, ({ request, address }) => {
      auth.limits.request(address);
      return { status: NO_CONTENT, headers: auth.signOut(request) };
    }),

    bodyRoute('POST', /^\/v1\/auth\/recover$/, RecoverRequest, async ({ request, body, address }) => {
      auth.limits.request(address);
      const checked = checkAccountName(body.name);
      const name = checked.ok ? checked.name : null;
      refuseBadPassword(body.password, name ?? body.name);
      const giveBack = auth.limits.signIn(address, name);
      const account = name === null ? null : auth.accounts.byName(name);
      const expected = account?.recoveryHash ?? randomBytes(RECOVERY_HASH_BYTES);
      if (!timingSafeEqual(recoveryHash(body.code), expected) || account === null) {
        throw accountRefused({ error: 'wrongRecoveryCode' });
      }
      giveBack();
      const passwordHash = await auth.hash(body.password);
      const recoveryCode = newRecoveryCode();
      const signedIn = auth.database.transaction(() => {
        // The old code works once, also for two requests at the same time.
        if (!auth.accounts.recover(account, passwordHash, recoveryHash(recoveryCode))) return null;
        auth.sessions.endOthers(account.id, null);
        const current = auth.accounts.byId(account.id);
        return current === null ? null : auth.signIn(request, current, body.transport);
      });
      if (signedIn === null) throw accountRefused({ error: 'wrongRecoveryCode' });
      auth.log('account recovered', { account: account.id });
      const answer: NewCodeAnswer = { ...signedIn.body, recoveryCode };
      return { status: OK, body: answer, headers: signedIn.headers };
    }),
  ];
}
