import { ClientKeyring, NETWORK_LIMIT_FACTOR } from '../http/client-address.js';
import { refused } from '../http/json-routes.js';
import { type Budget, type Claim, RateLimiter } from '../http/rate-limiter.js';
import { accountNameKey } from './name-key.js';

const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;

/** Everything a client sends to the account routes, whatever comes of it. */
const REQUESTS: Budget = { name: 'requests', amount: 200, windowMs: 10 * MINUTE_MS };
/** Sign-ins and recoveries of one client; each may cost a password hash. */
const SIGN_INS: Budget = { name: 'sign-ins', amount: 30, windowMs: 15 * MINUTE_MS };
/** Wrong passwords and codes for one name from everywhere. Wide, because a stranger can spend it and then
 *  keeps the owner from signing in on a new device. */
const GUESSES: Budget = { name: 'guesses', amount: 200, windowMs: HOUR_MS };
/** Wrong passwords of somebody signed in. */
const CONFIRMATIONS: Budget = { name: 'confirmations', amount: 10, windowMs: 15 * MINUTE_MS };
const NEW_ACCOUNTS: readonly Budget[] = [
  { name: 'accounts-hour', amount: 10, windowMs: HOUR_MS },
  { name: 'accounts-day', amount: 30, windowMs: DAY_MS },
];

/** Gives back what an attempt spent, once it proved honest. */
export type GiveBack = () => void;

/** The limits of the account routes, per client address and per account, held in memory only. */
export class AuthLimits {
  private readonly limiter: RateLimiter;
  private readonly keyring = new ClientKeyring();

  /** `now` is a clock that never goes back, in milliseconds. */
  constructor(now?: () => number) {
    this.limiter = new RateLimiter(now);
  }

  request(address: string): void {
    this.spend(this.perClient(REQUESTS, address));
  }

  /** `name` is null when no account can have it. Counted before the name is looked up, so a refusal does
   *  not tell whether an account exists. */
  signIn(address: string, name: string | null): GiveBack {
    const guess = name === null ? [] : [{ budget: GUESSES, key: accountNameKey(name) }];
    this.spend([...this.perClient(SIGN_INS, address), ...guess]);
    return () => this.limiter.giveBack(guess);
  }

  confirmation(accountId: string): GiveBack {
    return this.spend([{ budget: CONFIRMATIONS, key: accountId }]);
  }

  newAccount(address: string): GiveBack {
    return this.spend(NEW_ACCOUNTS.flatMap((budget) => this.perClient(budget, address)));
  }

  private spend(claims: readonly Claim[]): GiveBack {
    const retryAfterSeconds = this.limiter.take(claims);
    if (retryAfterSeconds !== null) throw refused({ error: 'rateLimited', retryAfterSeconds });
    return () => this.limiter.giveBack(claims);
  }

  private perClient(budget: Budget, address: string): Claim[] {
    const { key, network } = this.keyring.keysOf(address);
    return [
      { budget, key },
      ...(network === null ? [] : [{ budget, key: network, share: NETWORK_LIMIT_FACTOR }]),
    ];
  }
}
