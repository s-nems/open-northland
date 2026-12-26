import { emailAddress } from '@open-northland/data';
import type { GiveBack } from '../../http/client-limits.js';
import { refused } from '../../http/refusal.js';
import { errorMessage } from '../../log.js';
import type { Mail, Mailer } from '../../mail/mailer.js';
import type { AccountRow } from '../accounts.js';
import type { Auth } from '../auth.js';
import { accountRefused } from '../refusals.js';

/** The way mail goes out; refuses the request on a server without one. */
export function offeredMailer(auth: Auth): Mailer {
  if (auth.mailer === null) throw refused({ error: 'notOffered' });
  return auth.mailer;
}

/** The address as the accounts keep it; refuses text mail cannot reach. */
export function usableAddress(raw: string): string {
  const address = emailAddress(raw);
  if (address === null) throw accountRefused({ error: 'emailInvalid' });
  return address;
}

/** Counts the code a client at `address` has sent to `email` for a new account or address. Refuses the request
 *  when another account has the address. */
export function countNewAddress(auth: Auth, address: string, email: string): GiveBack {
  const giveBack = auth.limits.mail(address, email);
  // Counted like a mail, so nobody asks about one address after another.
  if (auth.emails.holder(email) !== null) throw accountRefused({ error: 'emailTaken' });
  return countToday(auth, giveBack, auth.limits.newAddressGoes());
}

/** Counts the code a client at `address` has sent to `email` for a new password, and finds the account it is
 *  for. Refuses the request when there is none. */
export function countReset(
  auth: Auth,
  address: string,
  email: string,
): { readonly account: AccountRow; readonly giveBack: GiveBack } {
  const giveBack = auth.limits.mail(address, email);
  const holder = auth.emails.resettable(email);
  const account = holder === null ? null : auth.accounts.byId(holder);
  // Counted as well, as above.
  if (account === null) throw accountRefused({ error: 'emailUnknown' });
  return { account, giveBack: countToday(auth, giveBack, auth.limits.resetGoes()) };
}

/** Joins what one code cost its asker and the whole server. Refuses the request when the server has sent its
 *  codes of the day (`today` is null): that is no doing of whoever asks, so they hear only that the mail did
 *  not go out, and the operator reads why. */
function countToday(auth: Auth, giveBack: GiveBack, today: GiveBack | null): GiveBack {
  if (today === null) {
    giveBack();
    auth.log('mail not sent', { error: 'too many mails in a day' });
    throw accountRefused({ error: 'mailNotSent' });
  }
  return () => {
    giveBack();
    today();
  };
}

/** Sends a mail its asker waits for and may hear about; refuses the request when it did not go. */
export async function sendNow(auth: Auth, mailer: Mailer, mail: Mail): Promise<void> {
  try {
    await mailer.send(mail);
  } catch (error) {
    auth.log('mail not sent', { error: errorMessage(error) });
    throw accountRefused({ error: 'mailNotSent' });
  }
}
