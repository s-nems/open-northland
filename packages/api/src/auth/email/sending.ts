import { emailAddress } from '@open-northland/data';
import { errorMessage } from '../../log.js';
import type { Mail, Mailer } from '../../mail/mailer.js';
import type { Auth } from '../auth.js';
import { accountRefused } from '../refusals.js';

/** The way mail goes out; refuses the request on a server without one. */
export function offeredMailer(auth: Auth): Mailer {
  if (auth.mailer === null) throw accountRefused({ error: 'notOffered' });
  return auth.mailer;
}

/** The address as the accounts keep it; refuses text mail cannot reach. */
export function usableAddress(raw: string): string {
  const address = emailAddress(raw);
  if (address === null) throw accountRefused({ error: 'emailInvalid' });
  return address;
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
