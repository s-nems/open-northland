import { type AuthFeatures, checkAccountName, emailAddress, LoginRequest } from '@open-northland/data';
import { NO_CONTENT, OK } from '../http/answering.js';
import { bodyRoute, type JsonRoute, plainRoute } from '../http/json-routes.js';
import type { Auth } from './auth.js';
import { accountNameKey } from './name-key.js';
import { TERMS_VERSION } from './open-account.js';
import { accountRefused } from './refusals.js';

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

/** Signing in with a password, and out. */
export function signInRoutes(auth: Auth): readonly JsonRoute[] {
  return [
    bodyRoute('POST', /^\/v1\/auth\/login$/, LoginRequest, async ({ request, body, address }) => {
      // An address is never a name too: no name has an `@`.
      const email = emailAddress(body.login);
      const checked = checkAccountName(body.login);
      const name = checked.ok ? checked.name : null;
      auth.refuseWhileBusy();
      const giveBack = auth.limits.signIn(address, email ?? (name && accountNameKey(name)));
      const byName = name === null ? null : auth.accounts.byName(name);
      const account = email === null ? byName : auth.accounts.byEmail(email);
      const right = await auth.verify(body.password, account?.passwordHash ?? null, giveBack);
      if (!right || account === null) throw accountRefused({ error: 'wrongCredentials' });
      // The hash took a while and the password may have changed since.
      const current = auth.accounts.byId(account.id);
      if (current === null || current.passwordHash !== account.passwordHash) {
        throw accountRefused({ error: 'wrongCredentials' });
      }
      const signedIn = auth.signIn(request, current, body.transport);
      return { status: OK, body: signedIn.body, headers: signedIn.headers };
    }),

    plainRoute('POST', /^\/v1\/auth\/logout$/, ({ request }) => ({
      status: NO_CONTENT,
      headers: auth.signOut(request),
    })),
  ];
}
