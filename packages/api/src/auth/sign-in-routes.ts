import { randomBytes, timingSafeEqual } from 'node:crypto';
import {
  type AuthFeatures,
  checkAccountName,
  LoginRequest,
  RecoverRequest,
  RegisterRequest,
} from '@open-northland/data';
import { bodyRoute, type JsonRoute, NO_CONTENT, OK, plainRoute } from '../http/json-routes.js';
import type { Auth } from './auth.js';
import { newAccountName, openAccount, TERMS_VERSION } from './open-account.js';
import { recoverAccount } from './recover-account.js';
import { accountRefused, refuseBadPassword } from './refusals.js';
import { recoveryHash } from './secrets.js';

const RECOVERY_HASH_BYTES = 32;

/** What this server offers, which a game asks before it shows any way to sign in. */
export function featuresRoute(auth: Auth): JsonRoute {
  return plainRoute('GET', /^\/v1\/auth\/features$/, () => {
    const body: AuthFeatures = {
      accounts: auth.enabled,
      google: auth.provider('google') !== null,
      discord: auth.provider('discord') !== null,
      email: auth.mailer !== null,
      terms: TERMS_VERSION,
    };
    return { status: OK, body };
  });
}

/** The ways to become signed in with a password, and out of it. */
export function signInRoutes(auth: Auth): readonly JsonRoute[] {
  return [
    bodyRoute('POST', /^\/v1\/auth\/register$/, RegisterRequest, async ({ request, body, address }) => {
      const name = newAccountName(auth, body.name, body.terms);
      refuseBadPassword(body.password, name);
      const giveBack = auth.limits.newAccount(address);
      const passwordHash = await auth.hash(body.password);
      try {
        return openAccount(auth, request, { name, passwordHash, transport: body.transport });
      } catch (error) {
        giveBack();
        throw error;
      }
    }),

    bodyRoute('POST', /^\/v1\/auth\/login$/, LoginRequest, async ({ request, body, address }) => {
      const checked = checkAccountName(body.name);
      const name = checked.ok ? checked.name : null;
      const giveBack = auth.limits.signIn(address, name);
      const account = name === null ? null : auth.accounts.byName(name);
      const right = await auth.verify(body.password, account?.passwordHash ?? null);
      if (!right || account === null) throw accountRefused({ error: 'wrongCredentials' });
      giveBack();
      // The hash took a while and the password may have changed since.
      const current = auth.accounts.byId(account.id);
      if (current === null || current.passwordHash !== account.passwordHash) throw auth.changedMeanwhile();
      const signedIn = auth.signIn(request, current, body.transport);
      await auth.refreshHash(current, body.password);
      return { status: OK, body: signedIn.body, headers: signedIn.headers };
    }),

    plainRoute('POST', /^\/v1\/auth\/logout$/, ({ request }) => ({
      status: NO_CONTENT,
      headers: auth.signOut(request),
    })),

    bodyRoute('POST', /^\/v1\/auth\/recover$/, RecoverRequest, async ({ request, body, address }) => {
      const checked = checkAccountName(body.name);
      const name = checked.ok ? checked.name : null;
      auth.limits.otherSignIn(address);
      refuseBadPassword(body.password, name ?? body.name);
      const account = name === null ? null : auth.accounts.byName(name);
      const expected = account?.recoveryHash ?? randomBytes(RECOVERY_HASH_BYTES);
      if (!timingSafeEqual(recoveryHash(body.code), expected) || account === null) {
        throw accountRefused({ error: 'wrongRecoveryCode' });
      }
      const recovery = { ...body, keepsEmail: false };
      const answer = await recoverAccount(auth, request, account, recovery, (passwordHash, newCode) =>
        // The old code works once, also for two requests at the same time.
        auth.accounts.recover(account, passwordHash, newCode),
      );
      if (answer === null) throw accountRefused({ error: 'wrongRecoveryCode' });
      return answer;
    }),
  ];
}
