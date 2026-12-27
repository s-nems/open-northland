import { RegisterConfirmRequest, RegisterRequest, type RegistrationAnswer } from '@open-northland/data';
import { OK } from '../http/answering.js';
import { bodyRoute, type JsonRoute } from '../http/json-routes.js';
import type { Auth } from './auth.js';
import { newMailedCode } from './email/codes.js';
import { signUpMail } from './email/mails.js';
import { countNewAddress, offeredMailer, sendNow, usableAddress } from './email/sending.js';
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
      auth.refuseWhileBusy();
      const giveBack = countNewAddress(auth, address, email);
      const { language, transport } = body;
      const registration = newToken();
      const code = newMailedCode();
      try {
        const passwordHash = await auth.hash(body.password);
        await sendNow(auth, mailer, signUpMail(email, language, code));
        const mailbox = { address: email, language };
        emails.signUps.hold(registration, { name, mailbox, passwordHash, transport }, code);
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
        const giveBack = auth.limits.mailedCode(address);
        const signUp = emails.signUps.check(body.registration, body.code, giveBack);
        // Both the name and the address may have gone to somebody else since the code was sent.
        const answer = openAccount(auth, request, signUp, (account) => {
          if (!emails.confirm(account.id, signUp.mailbox)) throw accountRefused({ error: 'emailTaken' });
        });
        emails.signUps.spend(body.registration);
        return answer;
      },
    ),
  ];
}
