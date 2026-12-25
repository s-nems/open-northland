import { createHmac, randomBytes, randomInt, timingSafeEqual } from 'node:crypto';
import { MAILED_CODE_DIGITS, MAILED_CODE_MINUTES } from '@open-northland/data';
import { accountRefused } from '../refusals.js';

const LIFETIME_MS = MAILED_CODE_MINUTES * 60_000;
/** Wrong tries at one code: five in a million each time somebody has one sent. */
const MAX_TRIES = 5;
/** Codes held at once; past it the oldest go, so a flood cannot fill the memory. None has a subject of more
 *  than a kilobyte. */
const MAX_CODES = 10_000;
const SECRET_BYTES = 32;

export function newMailedCode(): string {
  return String(randomInt(10 ** MAILED_CODE_DIGITS)).padStart(MAILED_CODE_DIGITS, '0');
}

interface Sent<Subject> {
  readonly subject: Subject;
  readonly hash: Buffer;
  readonly endsAt: number;
  tries: number;
}

/**
 * Short codes sent by mail, each for one subject. They stay in memory, hashed under a key of this run:
 * a stored hash of six digits is as good as the digits, so whoever read the database could have a reset
 * sent and take any account. A restart ends them, and the player asks for another.
 */
export class MailedCodes<Subject> {
  private readonly secret = randomBytes(SECRET_BYTES);
  private readonly sent = new Map<string, Sent<Subject>>();

  /** `now` is a clock that never goes back, in milliseconds. */
  constructor(private readonly now: () => number) {}

  /** Waits for `code` under `key` from now on; the one before it ends. */
  hold(key: string, subject: Subject, code: string): void {
    const now = this.now();
    this.sent.delete(key);
    // In the order they end, because all of them live equally long.
    for (const [old, { endsAt }] of this.sent) {
      if (endsAt > now && this.sent.size < MAX_CODES) break;
      this.sent.delete(old);
    }
    this.sent.set(key, { subject, hash: this.hash(key, code), endsAt: now + LIFETIME_MS, tries: 0 });
  }

  /** What the code was sent for. A wrong one is refused and counted; the right one stays until `spend`. */
  check(key: string, typed: string): Subject {
    const sent = this.live(key);
    if (sent === null) throw accountRefused({ error: 'codeEnded' });
    if (!timingSafeEqual(sent.hash, this.hash(key, typed.replace(/\D/g, '')))) {
      sent.tries += 1;
      if (sent.tries >= MAX_TRIES) this.sent.delete(key);
      throw accountRefused({ error: 'wrongCode' });
    }
    return sent.subject;
  }

  /** Ends a code; whether it still held. */
  spend(key: string): boolean {
    const held = this.live(key) !== null;
    this.sent.delete(key);
    return held;
  }

  /** What the code under `key` was sent for, while it holds. */
  subject(key: string): Subject | null {
    return this.live(key)?.subject ?? null;
  }

  private live(key: string): Sent<Subject> | null {
    const sent = this.sent.get(key);
    return sent === undefined || sent.endsAt <= this.now() ? null : sent;
  }

  private hash(key: string, code: string): Buffer {
    return createHmac('sha256', this.secret).update(`${key}:${code}`).digest();
  }
}
