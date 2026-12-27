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
  const giveBack = auth.limits.newAddress(address, email);
  // Counted like a mail, so nobody asks about one address after another.
  if (auth.emails.holder(email) !== null) throw accountRefused({ error: 'emailTaken' });
  return giveBack;
}

/** Counts the code a client at `address` has sent to `email` for a new password, and finds the account it is
 *  for. Refuses the request when there is none. */
export function countReset(
  auth: Auth,
  address: string,
  email: string,
): { readonly account: AccountRow; readonly giveBack: GiveBack } {
  const giveBack = auth.limits.reset(address, email);
  const holder = auth.emails.resettable(email);
  const account = holder === null ? null : auth.accounts.byId(holder);
  // Counted as well, as above.
  if (account === null) throw accountRefused({ error: 'emailUnknown' });
  return { account, giveBack };
}

/** Sends a mail; false, with a line in the log, when it did not go. */
export async function trySend(auth: Auth, mailer: Mailer, mail: Mail): Promise<boolean> {
  try {
    await mailer.send(mail);
    return true;
  } catch (error) {
    auth.log('mail not sent', { error: errorMessage(error) });
    return false;
  }
}

/** Sends the mail a request is for. When it did not go, gives back what it was counted as and refuses the
 *  request. */
export async function sendNow(auth: Auth, mailer: Mailer, mail: Mail, giveBack: GiveBack): Promise<void> {
  if (await trySend(auth, mailer, mail)) return;
  giveBack();
  throw accountRefused({ error: 'mailNotSent' });
}
