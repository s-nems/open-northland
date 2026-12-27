import { z } from 'zod';

/** A code the server mails, and how long it works. */
export const MAILED_CODE_DIGITS = 8;
export const MAILED_CODE_MINUTES = 15;
/** How long a new password may still be asked for by the address an account had before. */
export const FORMER_EMAIL_DAYS = 7;

/** The longest address mail can be sent to. */
export const MAX_EMAIL_ADDRESS = 254;
const Address = z.email().max(MAX_EMAIL_ADDRESS);

/** The address as the server keeps it, or null when mail cannot reach it. Lower case, because no mailbox
 *  in use tells two spellings apart. */
export function emailAddress(raw: string): string | null {
  const parsed = Address.safeParse(raw.trim().toLowerCase());
  return parsed.success ? parsed.data : null;
}
