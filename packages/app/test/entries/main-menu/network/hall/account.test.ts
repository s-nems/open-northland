import type { RankedTicketRequest } from '@open-northland/data';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { hallAccount } from '../../../../../src/entries/main-menu/network/hall/account.js';

const URL = 'wss://eu.test/';
const settled = () => new Promise((resolve) => setImmediate(resolve));

describe('the account in the hall', () => {
  const proven: string[] = [];
  const client = {
    nick: 'Ania',
    officialRelay: 'eu' as string | null,
    proveAccount: (ticket: string) => proven.push(ticket),
  };
  let inHall: boolean;
  let signedIn: boolean;
  let listener: () => void;
  const ticket = vi.fn(async ({ address }: RankedTicketRequest) => ({
    ok: true as const,
    value: { ticket: `for ${address}`, expiresAt: '' },
  }));
  const account = {
    name: 'Ania' as string | null,
    signedIn: async () => ({
      ok: true as const,
      value: signedIn ? ({ id: 'a1', name: 'Ania' } as never) : null,
    }),
    subscribe: (told: () => void) => {
      listener = told;
      return () => undefined;
    },
  };
  let own: ReturnType<typeof hallAccount>;

  beforeEach(() => {
    proven.length = 0;
    ticket.mockClear();
    Object.assign(client, { nick: 'Ania', officialRelay: 'eu' });
    account.name = 'Ania';
    inHall = true;
    signedIn = true;
    own = hallAccount({ account, api: { ticket }, hall: () => (inHall ? { url: URL, client } : null) });
  });

  it('is proved once to an official relay, by a ticket for its address', async () => {
    own.prove();
    listener();
    await settled();
    expect(proven).toEqual([`for ${URL}`]);
  });

  it.each([
    [
      'another nick',
      () => {
        client.nick = 'Smok';
      },
    ],
    [
      'a relay that is not official',
      () => {
        client.officialRelay = null;
      },
    ],
    [
      'nobody signed in',
      () => {
        account.name = null;
      },
    ],
    [
      'a session that ended',
      () => {
        signedIn = false;
      },
    ],
    [
      'a player in a room',
      () => {
        inHall = false;
      },
    ],
  ])('costs the accounts server no ticket with %s', async (_, change) => {
    change();
    own.prove();
    await settled();
    expect(ticket).not.toHaveBeenCalled();
    expect(proven).toEqual([]);
  });

  it('shows no ticket to a relay the player has left meanwhile, nor one it did not get', async () => {
    own.prove();
    inHall = false;
    await settled();
    inHall = true;
    ticket.mockResolvedValueOnce({ ok: false, error: { error: 'rankedClosed' } } as never);
    own.prove();
    await settled();
    expect(proven).toEqual([]);
    listener();
    await settled();
    expect(proven).toHaveLength(1);
  });
});
