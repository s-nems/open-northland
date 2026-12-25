import { afterEach, expect, it, vi } from 'vitest';
import { pingRelay } from '../../../../../src/entries/main-menu/network/server/ping.js';

afterEach(() => vi.unstubAllGlobals());

it('asks a relay under a path of its host at that path', async () => {
  const asked: string[] = [];
  vi.stubGlobal('fetch', async (url: URL) => {
    asked.push(url.origin + url.pathname);
    return new Response('{}');
  });
  await expect(pingRelay('wss://relay.test/ap')).resolves.toBeTypeOf('number');
  await pingRelay('ws://relay.test/');
  expect([...new Set(asked)]).toEqual(['https://relay.test/ap/healthz', 'http://relay.test/healthz']);
});

it('has no ping for a relay whose proxy answers in its place', async () => {
  vi.stubGlobal('fetch', async () => new Response('bad gateway', { status: 502 }));
  await expect(pingRelay('wss://relay.test')).resolves.toBeNull();
});
