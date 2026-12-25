import { RegisterConfirmRequest, RegisterRequest, type RegistrationAnswer } from '@open-northland/data';
import { bodyRoute, type JsonRoute, OK } from '../http/json-routes.js';
import type { Auth } from './auth.js';
import { newMailedCode } from './email/codes.js';
import { addressKnownMail, signUpMail } from './email/mails.js';
import { offeredMailer, sendNow, usableAddress } from './email/sending.js';
import { newAccountName, openAccount } from './open-account.js';
import { accountRefused, refuseBadPassword } from './refusals.js';
import { newToken } from './secrets.js';

/** A new account with a password: it is made, and its name taken, once the code mailed to its address comes
 *  back. */
export function signUpRoutes(auth: Auth): readonly JsonRoute[] {
  const { emails } = auth;
  return [
    bodyRoute('POST', /^\/v1\/auth\/register$/, RegisterRequest, async ({ body, address }) => {
      const mailer = offeredMailer(auth);
      const name = newAccountName(auth, body.name, body.terms);
      const email = usableAddress(body.email);
      refuseBadPassword(body.password, name);
      const giveBack = auth.limits.newAddressMail(address, email);
      const { language, transport } = body;
      const registration = newToken();
      const code = newMailedCode();
      try {
        const passwordHash = await auth.hash(body.password);
        const known = auth.accounts.byEmail(email);
        // One mail goes out either way and is waited for alike, so neither the answer nor its time tells
        // whether there is an account.
        const mail =
          known === null ? signUpMail(email, language, code) : addressKnownMail(email, language, known.name);
        await sendNow(auth, mailer, mail);
        const signUp = known === null ? { name, email, passwordHash, transport } : null;
        emails.signUps.hold(registration, signUp, code);
      } catch (error) {
        giveBack();
        throw error;
      }
      const answer: RegistrationAnswer = { registration };
      return { status: OK, body: answer };
    }),

    bodyRoute(
      'POST',
      /^\/v1\/auth\/register\/confirm$/,
      RegisterConfirmRequest,
      ({ request, body, address }) => {
        auth.limits.otherSignIn(address);
        const signUp = emails.signUps.check(body.registration, body.code);
        if (signUp === null) throw accountRefused({ error: 'codeEnded' });
        // Both the name and the address may have gone to somebody else since the code was sent.
        const answer = openAccount(auth, request, { ...signUp, address }, (account) => {
          if (!emails.confirm(account.id, signUp.email)) throw accountRefused({ error: 'emailTaken' });
        });
        emails.signUps.spend(body.registration);
        return answer;
      },
    ),
  ];
}
