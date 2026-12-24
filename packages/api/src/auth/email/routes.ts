import {
  type AccountAnswer,
  ConfirmEmailRequest,
  ConfirmRequest,
  type EmailResetAnswer,
  EmailResetConfirmRequest,
  EmailResetRequest,
  emailAddress,
  SetEmailRequest,
} from '@open-northland/data';
import { bodyRoute, type JsonRoute, OK } from '../../http/json-routes.js';
import { refused } from '../../http/refusal.js';
import { errorMessage } from '../../log.js';
import type { Mailer } from '../../mail/mailer.js';
import type { Auth } from '../auth.js';
import { recoverAccount } from '../recover-account.js';
import { accountRefused, refuseBadPassword } from '../refusals.js';
import { newToken } from '../secrets.js';
import { confirmMail, resetMail } from './mails.js';

/** The optional address an account is recovered through: it takes no part in signing in. */
export function emailRoutes(auth: Auth): readonly JsonRoute[] {
  const { emails } = auth;
  const offered = (): Mailer => {
    if (auth.mailer === null) throw accountRefused({ error: 'notOffered' });
    return auth.mailer;
  };
  const usable = (raw: string): string => {
    const address = emailAddress(raw);
    if (address === null) throw accountRefused({ error: 'emailInvalid' });
    return address;
  };

  return [
    bodyRoute('POST', /^\/v1\/auth\/email$/, SetEmailRequest, async ({ request, body, address }) => {
      const mailer = offered();
      const session = auth.requireSession(request);
      const email = usable(body.email);
      const account = await auth.confirmed(session, body.password);
      if (emails.of(account.id) !== email) {
        auth.limits.mail(address, email);
        auth.limits.anyMail();
        const code = emails.waiting.issue(account.id, email);
        try {
          await mailer.send(confirmMail(email, body.language, code));
        } catch (error) {
          auth.log('mail not sent', { error: errorMessage(error) });
          throw accountRefused({ error: 'mailNotSent' });
        }
      }
      const answer: AccountAnswer = { account: auth.view(account) };
      return { status: OK, body: answer };
    }),

    bodyRoute('POST', /^\/v1\/auth\/email\/confirm$/, ConfirmEmailRequest, ({ request, body }) => {
      const account = auth.accounts.byId(auth.requireSession(request).accountId);
      if (account === null) throw refused({ error: 'signedOut' });
      const email = emails.waiting.check(account.id, body.code);
      emails.waiting.spend(account.id);
      if (!emails.confirm(account.id, email)) throw accountRefused({ error: 'emailTaken' });
      const answer: AccountAnswer = { account: auth.view(account) };
      return { status: OK, body: answer };
    }),

    // Also where no mail is sent any more: an address can always be taken back.
    bodyRoute('POST', /^\/v1\/auth\/email\/remove$/, ConfirmRequest, async ({ request, body }) => {
      const account = await auth.confirmed(auth.requireSession(request), body.password);
      emails.remove(account.id);
      const answer: AccountAnswer = { account: auth.view(account) };
      return { status: OK, body: answer };
    }),

    bodyRoute('POST', /^\/v1\/auth\/email\/reset$/, EmailResetRequest, ({ body, address }) => {
      const mailer = offered();
      const email = usable(body.email);
      auth.limits.mail(address, email);
      const holder = emails.holder(email);
      const account = holder === null ? null : auth.accounts.byId(holder);
      const reset = newToken();
      const code = emails.resets.issue(reset, account && { accountId: account.id, address: email });
      // From here on nothing the asker sees or waits for may depend on whether there is an account.
      if (account !== null) {
        if (auth.limits.silentMail())
          auth.outbox.post(mailer, resetMail(email, body.language, code, account.name));
        else auth.log('mail not sent', { error: 'too many mails in an hour' });
      }
      const answer: EmailResetAnswer = { reset };
      return { status: OK, body: answer };
    }),

    bodyRoute(
      'POST',
      /^\/v1\/auth\/email\/reset\/confirm$/,
      EmailResetConfirmRequest,
      async ({ request, body, address }) => {
        auth.limits.otherSignIn(address);
        const reset = emails.resets.check(body.reset, body.code);
        const account = reset && auth.accounts.byId(reset.accountId);
        if (reset === null || account === null) throw accountRefused({ error: 'codeEnded' });
        refuseBadPassword(body.password, account.name);
        const answer = await recoverAccount(
          auth,
          request,
          account,
          { ...body, keepsEmail: true },
          (passwordHash, newCode) =>
            // The code works once, and not for an address the account no longer has.
            emails.resets.spend(body.reset) &&
            emails.holder(reset.address) === account.id &&
            auth.accounts.resetAccess(account.id, passwordHash, newCode),
        );
        if (answer === null) throw accountRefused({ error: 'codeEnded' });
        return answer;
      },
    ),
  ];
}
