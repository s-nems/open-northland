import { z } from 'zod';

/** The longest address mail can be sent to. */
export const MAX_EMAIL_ADDRESS = 254;
const Address = z.email().max(MAX_EMAIL_ADDRESS);

/** The address as the server keeps it, or null when mail cannot reach it. Lower case, because no mailbox
 *  in use tells two spellings apart. */
export function emailAddress(raw: string): string | null {
  const parsed = Address.safeParse(raw.trim().toLowerCase());
  return parsed.success ? parsed.data : null;
}
