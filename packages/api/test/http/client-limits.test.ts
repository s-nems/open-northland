import { expect, it } from 'vitest';
import { ClientLimits } from '../../src/http/client-limits.js';

const TRIES = { name: 'tries', amount: 2, windowMs: 60_000 };

it('gives one IPv6 /48 ten times what one client gets, however many addresses it asks from', () => {
  const limits = new ClientLimits(() => 0);
  const ask = (address: string): boolean => {
    try {
      limits.spend(limits.perClient(TRIES, address));
      return true;
    } catch {
      return false;
    }
  };
  const sites = Array.from({ length: 200 }, (_, n) => `2001:db8:1:${(n * 256).toString(16)}::1`);
  expect(sites.filter(ask)).toHaveLength(10 * TRIES.amount);
  expect(ask('2001:db8:2::1')).toBe(true);
});
