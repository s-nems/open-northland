import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';

/** Digits and letters without the ones people mix up; 32 of them, so a random byte picks one evenly. */
const ALPHABET = '0123456789abcdefghjkmnpqrstvwxyz';
const LETTER_BITS = 0x1f;
const ID_LETTERS = 16;
const TOKEN_BYTES = 32;
const TOKEN = /^[\w-]{43}$/;
/** 100 random bits: far past guessing, so a plain hash keeps it safe. */
const RECOVERY_LETTERS = 20;
const RECOVERY_GROUP = /.{5}(?=.)/g;

function randomLetters(count: number): string {
  return [...randomBytes(count)].map((byte) => ALPHABET[byte & LETTER_BITS]).join('');
}

/** An opaque id of an account or a session. */
export function newId(): string {
  return randomLetters(ID_LETTERS);
}

export function sha256(text: string): Buffer {
  return createHash('sha256').update(text).digest();
}

export function newToken(): string {
  return randomBytes(TOKEN_BYTES).toString('base64url');
}

export function isToken(text: string): boolean {
  return TOKEN.test(text);
}

/** Compares two secrets without telling by the time taken how much of them agrees. */
export function sameSecret(a: string, b: string): boolean {
  return timingSafeEqual(sha256(a), sha256(b));
}

/** What the database keeps of a session token, or null for text that is no token. */
export function tokenHash(token: string): Buffer | null {
  return isToken(token) ? sha256(token) : null;
}

/** A recovery code as the player writes it down, like `7K3QW-9XB2M-...`. */
export function newRecoveryCode(): string {
  return randomLetters(RECOVERY_LETTERS).toUpperCase().replace(RECOVERY_GROUP, '$&-');
}

/** What the database keeps of a recovery code: any case, dashes or not, and with the letters people read
 *  for a digit put right. */
export function recoveryHash(code: string): Buffer {
  const letters = code.toLowerCase().replace(/[^0-9a-z]/g, '');
  return sha256(letters.replaceAll('o', '0').replace(/[il]/g, '1'));
}
