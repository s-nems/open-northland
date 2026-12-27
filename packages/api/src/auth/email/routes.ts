import {
  type AccountAnswer,
  ConfirmEmailRequest,
  type EmailResetAnswer,
  EmailResetConfirmRequest,
  EmailResetRequest,
  SetEmailRequest,
} from '@open-northland/data';
import { OK } from '../../http/answering.js';
import { bodyRoute, type JsonRoute } from '../../http/json-routes.js';
import { refused } from '../../http/refusal.js';
import type { Auth } from '../auth.js';
import { accountRefused, refuseBadPassword } from '../refusals.js';
import { newToken } from '../secrets.js';
import { newMailedCode } from './codes.js';
import { confirmMail, movedMail, resetMail } from './mails.js';
import { countNewAddress, countReset, offeredMailer, sendNow, trySend, usableAddress } from './sending.js';

/** Changing the address of an account, and the new password it leads to. */
export function emailRoutes(auth: Auth): readonly JsonRoute[] {
  const { emails } = auth;

  return [
    bodyRoute('POST', /^\/v1\/auth\/email$/, SetEmailRequest, async ({ request, body, address }) => {
      const mailer = offeredMailer(auth);
      const session = auth.requireSession(request);
      const email = usableAddress(body.email);
      const account = await auth.confirmed(session, body.password, address);
      if (emails.of(account.id)?.address === email) {
        // Nothing to confirm, and the wish for another address is taken back.
        emails.waiting.spend(account.id);
      } else {
        const giveBack = countNewAddress(auth, address, email);
        const code = newMailedCode();
        try {
          await sendNow(auth, mailer, confirmMail(email, body.language, code));
        } catch (error) {
          giveBack();
          throw error;
        }
        // The session may have ended while the mail went out, by a reset that takes such wishes back.
        if (!auth.sessions.has(account.id, session.id)) throw refused({ error: 'signedOut' });
        emails.waiting.hold(account.id, { address: email, language: body.language }, code);
      }
      const answer: AccountAnswer = { account: auth.view(account) };
      return { status: OK, body: answer };
    }),

    bodyRoute(
      'POST',
      /^\/v1\/auth\/email\/confirm$/,
      ConfirmEmailRequest,
      async ({ request, body, address }) => {
        const mailer = offeredMailer(auth);
        const account = auth.accounts.byId(auth.requireSession(request).accountId);
        if (account === null) throw refused({ error: 'signedOut' });
        const giveBack = auth.limits.mailedCode(address);
        const next = emails.waiting.check(account.id, body.code, giveBack);
        emails.waiting.spend(account.id);
        const before = emails.of(account.id);
        if (!emails.confirm(account.id, next)) throw accountRefused({ error: 'emailTaken' });
        const answer: AccountAnswer = { account: auth.view(account) };
        if (before !== null && before.address !== next.address) {
          const leadsBack = emails.resettable(before.address) === account.id;
          // The change stands even if this mail does not go.
          await trySend(auth, mailer, movedMail(before, account.name, leadsBack));
        }
        return { status: OK, body: answer };
      },
    ),

    bodyRoute('POST', /^\/v1\/auth\/email\/reset$/, EmailResetRequest, async ({ body, address }) => {
      const mailer = offeredMailer(auth);
      const email = usableAddress(body.email);
      const { language } = body;
      const { account, giveBack } = countReset(auth, address, email);
      const reset = newToken();
      const code = newMailedCode();
      try {
        await sendNow(auth, mailer, resetMail(email, language, code, account.name));
      } catch (error) {
        giveBack();
        throw error;
      }
      emails.resets.hold(reset, { accountId: account.id, address: email, language }, code);
      const answer: EmailResetAnswer = { reset };
      return { status: OK, body: answer };
    }),

    // Whoever reads the account's mail gets it back: every session and every other way in ends, since a thief
    // may have added one.
    bodyRoute(
      'POST',
      /^\/v1\/auth\/email\/reset\/confirm$/,
      EmailResetConfirmRequest,
      async ({ request, body, address }) => {
        auth.refuseWhileBusy();
        const giveBack = auth.limits.mailedCode(address);
        const reset = emails.resets.check(body.reset, body.code, giveBack);
        const account = auth.accounts.byId(reset.accountId);
        if (account === null) throw accountRefused({ error: 'codeEnded' });
        refuseBadPassword(body.password, account.name);
        const passwordHash = await auth.hash(body.password);
        const signedIn = auth.database.transaction(() => {
          // The code works once, and not for an address that no longer leads to the account.
          if (!emails.resets.spend(body.reset) || emails.resettable(reset.address) !== account.id)
            return null;
          if (!auth.accounts.resetPassword(account.id, passwordHash)) return null;
          emails.confirm(account.id, reset);
          emails.waiting.spend(account.id);
          auth.sessions.endOthers(account.id, null);
          auth.outsideLogins.removeAll(account.id);
          const current = auth.accounts.byId(account.id);
          return current && auth.signIn(request, current, body.transport);
        });
        if (signedIn === null) throw accountRefused({ error: 'codeEnded' });
        auth.database.checkpoint();
        auth.log('password reset', { account: account.id });
        return { status: OK, body: signedIn.body, headers: signedIn.headers };
      },
    ),
  ];
}
