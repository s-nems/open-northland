import { emailAddress } from '@open-northland/data';
import type { GiveBack } from '../../http/client-limits.js';
import { refused } from '../../http/refusal.js';
import { errorMessage } from '../../log.js';
import type { Mail, Mailer } from '../../mail/mailer.js';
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

/** Tells the operator of a mail the server had no room for among those of the day. */
export function logMailSpent(auth: Auth): void {
  auth.log('mail not sent', { error: 'too many mails in a day' });
}

/** Counts the code a client at `address` has sent to `email` for a new account or address. Refuses the request
 *  when another account has the address, or when the server sent its codes of the day: that is no doing of
 *  whoever asks, so they hear only that the mail did not go out. */
export function countNewAddress(auth: Auth, address: string, email: string): GiveBack {
  const giveBack = auth.limits.mail(address, email);
  // Counted like a mail, so nobody asks about one address after another.
  if (auth.emails.holder(email) !== null) throw accountRefused({ error: 'emailTaken' });
  const giveBackDaily = auth.limits.newAddressGoes();
  if (giveBackDaily === null) {
    giveBack();
    logMailSpent(auth);
    throw accountRefused({ error: 'mailNotSent' });
  }
  return () => {
    giveBack();
    giveBackDaily();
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
