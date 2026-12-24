import { ClientLimits, type GiveBack } from '../http/client-limits.js';
import type { Budget } from '../http/rate-limiter.js';
import { accountNameKey } from './name-key.js';

const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;

/** Sign-ins and recoveries of one client; each may cost a password hash. */
const SIGN_INS: Budget = { name: 'sign-ins', amount: 30, windowMs: 15 * MINUTE_MS };
/** Wrong passwords for one name from everywhere. */
const GUESSES: Budget = { name: 'guesses', amount: 200, windowMs: HOUR_MS };
/** Tries at one name each client still has once strangers spent the budget above: names are public, and
 *  nobody may lock an owner out by guessing. */
const OWN_TRIES: Budget = { name: 'own-tries', amount: 3, windowMs: HOUR_MS };
/** Wrong passwords of somebody signed in. */
const CONFIRMATIONS: Budget = { name: 'confirmations', amount: 10, windowMs: 15 * MINUTE_MS };
const NEW_ACCOUNTS: readonly Budget[] = [
  { name: 'accounts-hour', amount: 10, windowMs: HOUR_MS },
  { name: 'accounts-day', amount: 30, windowMs: DAY_MS },
];
/** Questions how a sign-in through another service goes, asked every other second by a waiting page. They
 *  do not count as writes, or two players behind one address would use those up. */
export const ATTEMPT_POLLS: Budget = { name: 'attempt-polls', amount: 1200, windowMs: 10 * MINUTE_MS };

/** The limits of the account routes, held in memory only. */
export class AuthLimits {
  private readonly limits: ClientLimits;

  /** `now` is a clock that never goes back, in milliseconds. */
  constructor(now?: () => number) {
    this.limits = new ClientLimits(now);
  }

  /** `name` is null when no account can have it. Counted before the name is looked up, so a refusal does
   *  not tell whether an account exists. */
  signIn(address: string, name: string | null): GiveBack {
    this.limits.spend(this.limits.perClient(SIGN_INS, address));
    if (name === null) return () => undefined;
    const key = accountNameKey(name);
    return (
      this.limits.trySpend([{ budget: GUESSES, key }]) ??
      this.limits.spend(this.limits.perClient(OWN_TRIES, address, `:${key}`))
    );
  }

  /** A way in with nothing to guess, such as a recovery code, is limited by client alone: it must stay open
   *  to the owner of a name strangers guess at. */
  otherSignIn(address: string): void {
    this.limits.spend(this.limits.perClient(SIGN_INS, address));
  }

  confirmation(accountId: string): GiveBack {
    return this.limits.spend([{ budget: CONFIRMATIONS, key: accountId }]);
  }

  newAccount(address: string): GiveBack {
    return this.limits.spend(NEW_ACCOUNTS.flatMap((budget) => this.limits.perClient(budget, address)));
  }
}
