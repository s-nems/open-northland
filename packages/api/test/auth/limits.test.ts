import { describe, expect, it } from 'vitest';
import { AuthLimits } from '../../src/auth/limits.js';

const MINUTE = 60_000;
const DAY_MINUTES = 24 * 60;
/** What Resend's free plan sends in a day. */
const PLAN_MAILS = 100;

describe('AuthLimits', () => {
  it('sends fewer codes in a day than the mail provider takes, however many clients ask', () => {
    let now = 0;
    const limits = new AuthLimits(() => now);
    let asked = 0;
    /** Whether one more client got a code to one more address. */
    const newAddress = (): boolean => {
      asked += 1;
      try {
        limits.newAddressMail(`client ${asked}`, `n${asked}@mail.example`);
        return true;
      } catch {
        return false;
      }
    };
    const codesInADay = (): { newAddresses: number; resets: number } => {
      const sent = { newAddresses: 0, resets: 0 };
      for (let minute = 0; minute < DAY_MINUTES; minute++) {
        while (newAddress()) sent.newAddresses += 1;
        while (limits.resetGoes()) sent.resets += 1;
        now += MINUTE;
      }
      return sent;
    };
    const first = codesInADay();
    expect(first.newAddresses + first.resets).toBeLessThan(PLAN_MAILS);
    expect(codesInADay()).toEqual({ newAddresses: 40, resets: 10 });
  });
});
