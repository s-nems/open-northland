import { ClientLimits, type GiveBack } from '../http/client-limits.js';
import type { Budget } from '../http/rate-limiter.js';

const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;

/** Sign-ins and codes brought back by one client; each may cost a password hash. */
const SIGN_INS: Budget = { name: 'sign-ins', amount: 30, windowMs: 15 * MINUTE_MS };
/** Wrong passwords for one name or address from everywhere. */
const GUESSES: Budget = { name: 'guesses', amount: 200, windowMs: HOUR_MS };
/** Tries at one name or address each client still has once strangers spent the budget above: names are
 *  public, and nobody may lock an owner out by guessing. */
const OWN_TRIES: Budget = { name: 'own-tries', amount: 3, windowMs: HOUR_MS };
/** Wrong passwords of somebody signed in. */
const CONFIRMATIONS: Budget = { name: 'confirmations', amount: 10, windowMs: 15 * MINUTE_MS };
/** Questions how a sign-in through another service goes, asked every other second by a waiting page. They
 *  do not count as writes, or two players behind one address would use those up. */
export const ATTEMPT_POLLS: Budget = { name: 'attempt-polls', amount: 1200, windowMs: 10 * MINUTE_MS };
/** Codes one client has sent, wherever to. The server has no limit for all of them together: on a day many
 *  players come it would turn them away, and the mail provider has its own. */
const CLIENT_MAILS: readonly Budget[] = [
  { name: 'client-mails-hour', amount: 10, windowMs: HOUR_MS },
  { name: 'client-mails-day', amount: 30, windowMs: DAY_MS },
];
/** Codes sent to one address, whoever asks. */
const ADDRESS_MAILS: readonly Budget[] = [
  { name: 'address-mails-hour', amount: 3, windowMs: HOUR_MS },
  { name: 'address-mails-day', amount: 8, windowMs: DAY_MS },
];
/** One code to an address each client may still ask for once strangers spent the budget above, so nobody
 *  keeps its owner from a reset. */
const OWN_MAIL: Budget = { name: 'own-mail', amount: 1, windowMs: DAY_MS };

/** The limits of the account routes, held in memory only. */
export class AuthLimits {
  private readonly limits: ClientLimits;

  /** `now` is a clock that never goes back, in milliseconds. */
  constructor(now?: () => number) {
    this.limits = new ClientLimits(now);
  }

  /** `login` is the key of the name or the address signed in with, null when no account can have it. Counted
   *  before it is looked up, so a refusal does not tell whether an account exists; the two of one account
   *  count apart for the same reason. */
  signIn(address: string, login: string | null): GiveBack {
    this.limits.spend(this.limits.perClient(SIGN_INS, address));
    if (login === null) return () => undefined;
    return this.limits.spendEither(
      [{ budget: GUESSES, key: login }],
      this.limits.perClient(OWN_TRIES, address, `:${login}`),
    );
  }

  /** A way in without a password to guess, such as a mailed code, is limited by client alone: it must stay
   *  open to the owner of a name strangers guess at. */
  otherSignIn(address: string): void {
    this.limits.spend(this.limits.perClient(SIGN_INS, address));
  }

  confirmation(accountId: string): GiveBack {
    return this.limits.spend([{ budget: CONFIRMATIONS, key: accountId }]);
  }

  /** A code to `email` for a client at `address`, or the word whether an account has the address. Counted
   *  before anything is looked up, so a refusal does not tell it. */
  mail(address: string, email: string): GiveBack {
    const always = CLIENT_MAILS.flatMap((budget) => this.limits.perClient(budget, address));
    return this.limits.spendEither(
      [...always, ...ADDRESS_MAILS.map((budget) => ({ budget, key: email }))],
      [...always, ...this.limits.perClient(OWN_MAIL, address, `:${email}`)],
    );
  }
}
