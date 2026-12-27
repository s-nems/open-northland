import { randomInt } from 'node:crypto';
import { MAILED_CODE_DIGITS, MAILED_CODE_MINUTES } from '@open-northland/data';
import type { GiveBack } from '../../http/client-limits.js';
import { accountRefused } from '../refusals.js';
import { sameSecret } from '../secrets.js';

const LIFETIME_MS = MAILED_CODE_MINUTES * 60_000;
/** Wrong tries at one code: five in a million each time somebody has one sent. */
const MAX_TRIES = 5;
/** Codes held at once; past it the oldest go, so a flood cannot fill the memory. None has a subject of more
 *  than a kilobyte. */
const MAX_CODES = 10_000;

export function newMailedCode(): string {
  return String(randomInt(10 ** MAILED_CODE_DIGITS)).padStart(MAILED_CODE_DIGITS, '0');
}

interface Sent<Subject> {
  readonly subject: Subject;
  readonly code: string;
  readonly endsAt: number;
  tries: number;
}

/**
 * Short codes sent by mail, each for one subject. They stay in memory: whoever read them in the database could
 * have a reset sent and take any account, and a hash of six digits hides nothing. A restart ends them, and the
 * player asks for another.
 */
export class MailedCodes<Subject> {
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
    this.sent.set(key, { subject, code, endsAt: now + LIFETIME_MS, tries: 0 });
  }

  /** What the code was sent for. A wrong one is refused and counted, and alone costs the client the try `giveBack`
   *  stands for; the right one stays until `spend`. */
  check(key: string, typed: string, giveBack: GiveBack): Subject {
    const sent = this.live(key);
    if (sent !== null && !sameSecret(sent.code, typed.replace(/\D/g, ''))) {
      sent.tries += 1;
      if (sent.tries >= MAX_TRIES) this.sent.delete(key);
      throw accountRefused({ error: 'wrongCode' });
    }
    giveBack();
    if (sent === null) throw accountRefused({ error: 'codeEnded' });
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
}
