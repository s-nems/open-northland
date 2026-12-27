import { ClientKeyring } from './client-address.js';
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

  /** One use by a client, and by the IPv6 networks it is in, which many clients share, at a multiple. `about`
   *  narrows the use to one subject, such as a name. */
  perClient(budget: Budget, address: string, about = ''): Claim[] {
    const { counted } = this.keyring.keysOf(address);
    return counted.map(({ key, share }) => ({ budget, key: `${key}${about}`, share }));
  }

  /** Spends every claim, or refuses the request while one of them is used up. */
  spend(claims: readonly Claim[]): void {
    this.spendOneOf(claims, [[]]);
  }

  /** Spends `always` with the first of `ways` that is not used up, or refuses with the shortest wait. Gives
   *  back that way alone. */
  spendOneOf(always: readonly Claim[], ways: readonly (readonly Claim[])[]): GiveBack {
    const waits: number[] = [];
    for (const way of ways) {
      const wait = this.limiter.take([...always, ...way]);
      if (wait === null) return () => this.limiter.giveBack(way);
      waits.push(wait);
    }
    throw refused({ error: 'rateLimited', retryAfterSeconds: Math.min(...waits) });
  }
}
