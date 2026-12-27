import { ClientLimits, type GiveBack } from '../http/client-limits.js';
import type { Budget, Claim } from '../http/rate-limiter.js';

const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;

/** Sign-ins, codes brought back and passwords given again by one client; each may cost a password hash. A client
 *  may be a crowd behind one address, a school or a mobile network, so its budgets here leave room for many. */
const SIGN_INS: Budget = { name: 'sign-ins', amount: 60, windowMs: 15 * MINUTE_MS };
/** Wrong passwords for one name or address from everywhere. */
const GUESSES: Budget = { name: 'guesses', amount: 200, windowMs: HOUR_MS };
/** Tries at one name or address each client still has once strangers spent the budget above: names are
 *  public, and nobody may lock an owner out by guessing. */
const OWN_TRIES: Budget = { name: 'own-tries', amount: 3, windowMs: HOUR_MS };
/** Wrong passwords of somebody signed in. */
const CONFIRMATIONS: Budget = { name: 'confirmations', amount: 10, windowMs: 15 * MINUTE_MS };
/** Questions how a sign-in through another service goes, asked every other second by a waiting page. They
 *  do not count as writes, or two players behind one address would use those up. */
export const ATTEMPT_POLLS: Budget = { name: 'attempt-polls', amount: 3000, windowMs: 10 * MINUTE_MS };
/** Wrong mailed codes one client brought back, whatever they were for. One code allows a few tries; this ends the
 *  guessing at one after another. */
const WRONG_CODES: Budget = { name: 'wrong-codes', amount: 20, windowMs: DAY_MS };
/** Codes one client has sent, wherever to. The server has no limit for all of them together: on a day many
 *  players come it would turn them away, and the mail provider has its own. */
const CLIENT_MAILS: readonly Budget[] = [
  { name: 'client-mails-hour', amount: 30, windowMs: HOUR_MS },
  { name: 'client-mails-day', amount: 60, windowMs: DAY_MS },
];
/** Codes sent to one address, whoever asks. */
const ADDRESS_MAILS: readonly Budget[] = [
  { name: 'address-mails-hour', amount: 3, windowMs: HOUR_MS },
  { name: 'address-mails-day', amount: 8, windowMs: DAY_MS },
];
/** One reset each client may still ask for once strangers spent the budget above, so nobody keeps the owner of
 *  an address from one. Not a sign-up, or everybody could have one more mail sent to anybody. */
const OWN_RESET: Budget = { name: 'own-reset', amount: 1, windowMs: DAY_MS };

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
    const always = this.limits.perClient(SIGN_INS, address);
    if (login === null) return this.limits.spendOneOf(always, [[]]);
    const own = this.limits.perClient(OWN_TRIES, address, `:${login}`);
    return this.limits.spendOneOf(always, [[{ budget: GUESSES, key: login }], own]);
  }

  /** A sign-in through another service. */
  outsideSignIn(address: string): void {
    this.limits.spend(this.limits.perClient(SIGN_INS, address));
  }

  /** A mailed code brought back; the try is to be given back unless the code was wrong. Limited by client alone:
   *  this way in must stay open to the owner of a name strangers guess at. */
  mailedCode(address: string): GiveBack {
    const always = this.limits.perClient(SIGN_INS, address);
    return this.limits.spendOneOf(always, [this.limits.perClient(WRONG_CODES, address)]);
  }

  /** A password given again. The try given back when it was right is the account's: a hash was made for the
   *  client all the same. */
  confirmation(address: string, accountId: string): GiveBack {
    const always = this.limits.perClient(SIGN_INS, address);
    return this.limits.spendOneOf(always, [[{ budget: CONFIRMATIONS, key: accountId }]]);
  }

  /** A code to a new address `email` for a client at `address`, or the word that an account has it. Counted
   *  before anything is looked up, so a refusal does not tell it. Gives back what the address may get, not what
   *  the client may ask for: each asking may have cost a password hash. */
  newAddress(address: string, email: string): GiveBack {
    return this.mail(address, [toMailbox(email)]);
  }

  /** The same for a new password of the account at `email`. */
  reset(address: string, email: string): GiveBack {
    const own = this.limits.perClient(OWN_RESET, address, `:${email}`);
    return this.mail(address, [toMailbox(email), own]);
  }

  private mail(address: string, ways: readonly (readonly Claim[])[]): GiveBack {
    const always = CLIENT_MAILS.flatMap((budget) => this.limits.perClient(budget, address));
    return this.limits.spendOneOf(always, ways);
  }
}

function toMailbox(email: string): Claim[] {
  return ADDRESS_MAILS.map((budget) => ({ budget, key: email }));
}
