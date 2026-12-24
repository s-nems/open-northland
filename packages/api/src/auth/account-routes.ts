import {
  type AccountAnswer,
  ChangePasswordRequest,
  ConfirmRequest,
  type RecoveryCodeAnswer,
  RenameRequest,
  type SessionsAnswer,
} from '@open-northland/data';
import { bodyRoute, type JsonRoute, NO_CONTENT, OK, plainRoute, refused } from '../http/json-routes.js';
import type { Auth } from './auth.js';
import { accountRefused, refuseBadPassword } from './refusals.js';
import { newRecoveryCode, recoveryHash } from './secrets.js';

/** What somebody signed in may do with their own account. */
export function accountRoutes(auth: Auth): readonly JsonRoute[] {
  return [
    plainRoute('GET', /^\/v1\/auth\/me$/, ({ request }) => {
      const account = auth.accounts.byId(auth.requireSession(request).accountId);
      if (account === null) throw refused({ error: 'signedOut' }, auth.forget(request));
      const body: AccountAnswer = { account: auth.accounts.view(account) };
      return { status: OK, body, headers: auth.keepCookie(request) };
    }),

    bodyRoute('POST', /^\/v1\/auth\/name$/, RenameRequest, ({ request, body, address }) => {
      auth.limits.request(address);
      const session = auth.requireSession(request);
      const renamed = auth.accounts.rename(session.accountId, auth.allowedName(body.name));
      if (renamed.done) {
        const answer: AccountAnswer = { account: auth.accounts.view(renamed.account) };
        return { status: OK, body: answer };
      }
      if (renamed.reason === 'tooSoon') {
        const availableAt = new Date(renamed.availableAt).toISOString();
        throw accountRefused({ error: 'renameTooSoon', availableAt });
      }
      throw renamed.reason === 'taken'
        ? accountRefused({ error: 'nameTaken' })
        : refused({ error: 'signedOut' });
    }),

    bodyRoute('POST', /^\/v1\/auth\/password$/, ChangePasswordRequest, async ({ request, body, address }) => {
      auth.limits.request(address);
      const session = auth.requireSession(request);
      refuseBadPassword(body.password, session.name);
      const account = await auth.confirmed(session, body.current);
      const passwordHash = await auth.hash(body.password);
      const changed = auth.database.transaction(() => {
        if (!auth.accounts.setPassword(account, passwordHash)) return null;
        // Whoever else knew the old password is signed out with it.
        auth.sessions.endOthers(account.id, session.id);
        return auth.accounts.byId(account.id);
      });
      if (changed === null) throw refused({ error: 'signedOut' });
      const answer: AccountAnswer = { account: auth.accounts.view(changed) };
      return { status: OK, body: answer };
    }),

    bodyRoute('POST', /^\/v1\/auth\/recovery-code$/, ConfirmRequest, async ({ request, body, address }) => {
      auth.limits.request(address);
      const account = await auth.confirmed(auth.requireSession(request), body.password);
      const recoveryCode = newRecoveryCode();
      auth.accounts.setRecoveryHash(account.id, recoveryHash(recoveryCode));
      const answer: RecoveryCodeAnswer = { recoveryCode };
      return { status: OK, body: answer };
    }),

    bodyRoute('POST', /^\/v1\/auth\/delete$/, ConfirmRequest, async ({ request, body, address }) => {
      auth.limits.request(address);
      const account = await auth.confirmed(auth.requireSession(request), body.password);
      auth.accounts.erase(account.id);
      auth.log('account deleted', { account: account.id });
      return { status: NO_CONTENT, headers: auth.forget(request) };
    }),

    plainRoute('GET', /^\/v1\/auth\/sessions$/, ({ request }) => {
      const session = auth.requireSession(request);
      const answer: SessionsAnswer = {
        sessions: auth.sessions.list(session.accountId).map((listed) => ({
          id: listed.id,
          transport: listed.transport,
          createdAt: new Date(listed.createdAt).toISOString(),
          lastSeenAt: new Date(listed.lastSeenAt).toISOString(),
          current: listed.id === session.id,
        })),
      };
      return { status: OK, body: answer };
    }),

    plainRoute('DELETE', /^\/v1\/auth\/sessions\/([0-9a-z]+)$/, ({ request, params, address }) => {
      auth.limits.request(address);
      const session = auth.requireSession(request);
      const [id = ''] = params;
      if (!auth.sessions.end(session.accountId, id)) throw refused({ error: 'notFound' });
      return { status: NO_CONTENT, headers: id === session.id ? auth.forget(request) : {} };
    }),
  ];
}
