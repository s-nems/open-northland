import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';

/** Digits and letters without the ones people mix up; 32 of them, so a random byte picks one evenly. */
const ALPHABET = '0123456789abcdefghjkmnpqrstvwxyz';
const LETTER_BITS = 0x1f;
const ID_LETTERS = 16;
const TOKEN_BYTES = 32;
const TOKEN = /^[\w-]{43}$/;

/** An opaque id of an account or a session. */
export function newId(): string {
  return [...randomBytes(ID_LETTERS)].map((byte) => ALPHABET[byte & LETTER_BITS]).join('');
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
