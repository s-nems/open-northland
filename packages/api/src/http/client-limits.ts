import { ClientKeyring, NETWORK_LIMIT_FACTOR } from './client-address.js';
import { type Budget, type Claim, RateLimiter } from './rate-limiter.js';
import { refused } from './refusal.js';

/** Gives back what an attempt spent, once it proved honest. */
export type GiveBack = () => void;

/** Budgets of clients by their address, which is never kept, and of anything else that has a key. */
export class ClientLimits {
  private readonly limiter: RateLimiter;
  private readonly keyring = new ClientKeyring();

  /** `now` is a clock that never goes back, in milliseconds. */
  constructor(now?: () => number) {
    this.limiter = new RateLimiter(now);
  }

  /** One use by a client, and by its IPv6 network, which many clients share, at a multiple. `about`
   *  narrows the use to one subject, such as a name. */
  perClient(budget: Budget, address: string, about = ''): Claim[] {
    const { key, network } = this.keyring.keysOf(address);
    return [
      { budget, key: `${key}${about}` },
      ...(network === null ? [] : [{ budget, key: `${network}${about}`, share: NETWORK_LIMIT_FACTOR }]),
    ];
  }

  /** Spends every claim, or refuses the request while one of them is used up. */
  spend(claims: readonly Claim[]): GiveBack {
    const retryAfterSeconds = this.limiter.take(claims);
    if (retryAfterSeconds !== null) throw refused({ error: 'rateLimited', retryAfterSeconds });
    return () => this.limiter.giveBack(claims);
  }

  /** Spends `claims`, or `others` once one of those is used up. Refuses with the shorter wait of the two. */
  spendEither(claims: readonly Claim[], others: readonly Claim[]): GiveBack {
    const wait = this.limiter.take(claims);
    if (wait === null) return () => this.limiter.giveBack(claims);
    const otherWait = this.limiter.take(others);
    if (otherWait === null) return () => this.limiter.giveBack(others);
    throw refused({ error: 'rateLimited', retryAfterSeconds: Math.min(wait, otherWait) });
  }

  /** Spends the claims if they are all free; null when one is used up. */
  trySpend(claims: readonly Claim[]): GiveBack | null {
    return this.limiter.take(claims) === null ? () => this.limiter.giveBack(claims) : null;
  }
}
