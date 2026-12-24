import { expect, it, vi } from 'vitest';
import {
  type RankedPlayDeps,
  rankedPlay,
  rankedStatus,
} from '../../../../../src/entries/main-menu/network/ranked/play.js';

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

it('keeps what a refused ticket told when the relay stops taking ranked rooms after it', async () => {
  let relay = official(true);
  const play = rankedPlay({
    api: {
      config: async () => ({ ok: true, value: { open: true, settings: null, relays: RELAYS } }),
      profile: async () => ({ ok: false, error: { error: 'unreachable' } }),
    } as unknown as RankedPlayDeps['api'],
    account: {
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
  play.isShut('closed');
  relay = official(false);
  play.relayChanged();
  expect(play.status()).toBe('closed');
  play.dispose();
});
