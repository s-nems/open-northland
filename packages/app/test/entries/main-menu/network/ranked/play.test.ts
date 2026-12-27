import { afterEach, expect, it, vi } from 'vitest';
import {
  type RankedPlayDeps,
  rankedPlay,
  rankedStatus,
} from '../../../../../src/entries/main-menu/network/ranked/play.js';
import { OGAR } from '../../account/support.js';

afterEach(() => vi.useRealTimers());

const RELAYS = [{ id: 'eu', url: 'wss://eu.example' }];
const official = (offersRanked: boolean) => ({ url: 'wss://eu.example/', officialRelay: 'eu', offersRanked });
const told = (open: boolean) => ({ kind: 'told', open }) as const;

it('says why there are no ranked games: closed, out of reach, or not on this server', () => {
  expect(rankedStatus(official(true), told(true), RELAYS)).toBe('open');
  expect(rankedStatus(official(false), told(false), RELAYS)).toBe('closed');
  // The accounts server answers this page and not the relay, which then takes no ranked room either.
  expect(rankedStatus(official(false), told(true), RELAYS)).toBe('unreachable');
  expect(rankedStatus(official(true), { kind: 'silent' }, RELAYS)).toBe('unreachable');
  const plain = { url: 'wss://eu.example/', officialRelay: null, offersRanked: false };
  expect(rankedStatus(plain, told(true), RELAYS)).toBe('notHere');
  expect(rankedStatus(official(false), { kind: 'asking' }, RELAYS)).toBe('asking');
});

it('offers no ranked games on a relay that only says it is official', () => {
  const posing = { ...official(true), url: 'wss://evil.example/' };
  expect(rankedStatus(posing, told(true), RELAYS)).toBe('notHere');
  // Nor before the accounts server named the relays.
  expect(rankedStatus(posing, { kind: 'asking' }, null)).toBe('asking');
  expect(rankedStatus(posing, { kind: 'silent' }, null)).toBe('unreachable');
});

it('asks the accounts server once for a player who comes in, and again once the relay changed its word', async () => {
  let relay: ReturnType<typeof official> | null = null;
  const config = vi.fn(async () => ({ ok: true, value: { open: true, settings: null, relays: RELAYS } }));
  const profile = vi.fn(async () => ({ ok: false, error: { error: 'unreachable' } }));
  const play = rankedPlay({
    api: { config, profile } as unknown as RankedPlayDeps['api'],
    account: {
      id: OGAR.id,
      name: OGAR.name,
      signedIn: async () => ({ ok: true, value: OGAR }),
      subscribe: () => () => undefined,
    },
    relay: () => relay,
    onChanged: () => undefined,
  });
  play.show(true);
  await vi.waitFor(() => expect(profile).toHaveBeenCalledOnce());
  relay = official(false);
  play.relayChanged();
  play.relayChanged();
  expect(config).toHaveBeenCalledOnce();
  relay = official(true);
  play.relayChanged();
  expect(config).toHaveBeenCalledTimes(2);
  play.dispose();
});

it('keeps what a refused ticket told when the relay stops taking ranked rooms after it', async () => {
  let relay = official(true);
  const play = rankedPlay({
    api: {
      config: async () => ({ ok: true, value: { open: true, settings: null, relays: RELAYS } }),
      profile: async () => ({ ok: false, error: { error: 'unreachable' } }),
    } as unknown as RankedPlayDeps['api'],
    account: {
      id: null,
      name: null,
      signedIn: async () => ({ ok: true, value: null }),
      subscribe: () => () => undefined,
    },
    relay: () => relay,
    onChanged: () => undefined,
  });
  play.relayChanged();
  play.show(true);
  await vi.waitFor(() => expect(play.config).not.toBeNull());
  expect(play.status()).toBe('open');
  play.heardShut('closed');
  relay = official(false);
  play.relayChanged();
  expect(play.status()).toBe('closed');
  play.dispose();
});

it('asks only whether ranked games are open while they are closed, not where the player stands again', async () => {
  const ROUND_MS = 15_000;
  vi.useFakeTimers();
  const config = vi.fn(async () => ({ ok: true, value: { open: false, settings: null, relays: RELAYS } }));
  const profile = vi.fn(async () => ({ ok: true, value: { standing: null } }));
  const play = rankedPlay({
    api: { config, profile } as unknown as RankedPlayDeps['api'],
    account: {
      id: OGAR.id,
      name: OGAR.name,
      signedIn: async () => ({ ok: true, value: OGAR }),
      subscribe: () => () => undefined,
    },
    relay: () => official(false),
    onChanged: () => undefined,
  });
  play.show(true);
  await vi.advanceTimersByTimeAsync(3 * ROUND_MS);
  expect([config.mock.calls.length, profile.mock.calls.length]).toEqual([4, 1]);
  // Back from a game, the points may be others.
  play.show(false);
  play.show(true);
  expect(config).toHaveBeenCalledTimes(5);
  await vi.advanceTimersByTimeAsync(0);
  expect(profile).toHaveBeenCalledTimes(2);
  play.dispose();
});

it("asks for the player's own standing until it is there, a slow answer once", async () => {
  const ROUND_MS = 15_000;
  vi.useFakeTimers();
  const answers = [
    { ok: false, error: { error: 'internal' } },
    { ok: true, value: { standing: null } },
  ];
  const profile = vi.fn(async () => {
    await new Promise((resolve) => setTimeout(resolve, ROUND_MS + 1));
    return answers.shift();
  });
  const play = rankedPlay({
    api: {
      config: async () => ({ ok: true, value: { open: true, settings: null, relays: RELAYS } }),
      profile,
    } as unknown as RankedPlayDeps['api'],
    account: {
      id: OGAR.id,
      name: OGAR.name,
      signedIn: async () => ({ ok: true, value: OGAR }),
      subscribe: () => () => undefined,
    },
    relay: () => official(true),
    onChanged: () => undefined,
  });
  play.show(true);
  await vi.advanceTimersByTimeAsync(2 * ROUND_MS - 1);
  expect(play.status()).toBe('open');
  expect([play.own, profile.mock.calls.length]).toEqual([undefined, 1]);
  await vi.advanceTimersByTimeAsync(2 * ROUND_MS + 2);
  expect(play.own).toEqual({ account: OGAR.id, name: OGAR.name, standing: null });
  await vi.advanceTimersByTimeAsync(4 * ROUND_MS);
  expect(profile).toHaveBeenCalledTimes(2);
  play.dispose();
});
