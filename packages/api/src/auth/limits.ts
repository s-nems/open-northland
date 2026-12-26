import { ClientLimits, type GiveBack } from '../http/client-limits.js';
import type { Budget, Claim } from '../http/rate-limiter.js';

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
const NEW_ACCOUNTS: readonly Budget[] = [
  { name: 'accounts-hour', amount: 10, windowMs: HOUR_MS },
  { name: 'accounts-day', amount: 30, windowMs: DAY_MS },
];
/** Questions how a sign-in through another service goes, asked every other second by a waiting page. They
 *  do not count as writes, or two players behind one address would use those up. */
export const ATTEMPT_POLLS: Budget = { name: 'attempt-polls', amount: 1200, windowMs: 10 * MINUTE_MS };
/** Codes one client has sent, wherever to. */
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
/** Codes of the whole server. Resend's free plan sends 100 mails a day and 3,000 a month. A flood gets almost
 *  twice a budget through on its first day, 98 codes in all, and 50 on each day after. Resets count apart, so
 *  that a flood of sign-ups leaves the owner of an account a way back. */
const ALL_NEW_ADDRESSES: Claim = {
  budget: { name: 'all-new-addresses', amount: 40, windowMs: DAY_MS },
  key: '',
};
const ALL_RESETS: Claim = { budget: { name: 'all-resets', amount: 10, windowMs: DAY_MS }, key: '' };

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

  /** The code of a new account or address, sent to `email` for a client at `address`, or the word that the
   *  address is taken. */
  newAddressMail(address: string, email: string): GiveBack {
    return this.mail(address, email, [ALL_NEW_ADDRESSES]);
  }

  /** The code of a reset. Whether the server has sent too many is not for its asker to hear. */
  resetMail(address: string, email: string): GiveBack {
    return this.mail(address, email, []);
  }

  /** Counts a reset that finds an account, before its mail; false when the server has sent too many. */
  resetGoes(): boolean {
    return this.limits.trySpend([ALL_RESETS]) !== null;
  }

  /** Counted before anything is looked up, so a refusal does not tell whether the address belongs to an
   *  account. */
  private mail(address: string, email: string, server: readonly Claim[]): GiveBack {
    const always = [...CLIENT_MAILS.flatMap((budget) => this.limits.perClient(budget, address)), ...server];
    return this.limits.spendEither(
      [...always, ...ADDRESS_MAILS.map((budget) => ({ budget, key: email }))],
      [...always, ...this.limits.perClient(OWN_MAIL, address, `:${email}`)],
    );
  }

  newAccount(address: string): GiveBack {
    return this.limits.spend(NEW_ACCOUNTS.flatMap((budget) => this.limits.perClient(budget, address)));
  }
}
