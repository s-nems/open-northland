import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { ONLINE_MAX_AGE_SECONDS, OnlineCount } from '../../src/online/online-count.js';
import { startApiServer } from '../../src/server.js';
import { DataStore } from '../../src/store.js';

const EU = 'https://eu.test/healthz';
const NA = 'https://na.test/healthz';
const AP = 'https://ap.test/healthz';
const OVERSIZED = 'x'.repeat(5000);

function relays(answers: Readonly<Record<string, () => Response>>) {
  const asked: string[] = [];
  let nowMs = 0;
  const count = new OnlineCount(
    [EU, NA, AP],
    async (url) => {
      asked.push(url);
      const answer = answers[url];
      if (answer === undefined) throw new TypeError('offline');
      return answer();
    },
    () => undefined,
    () => nowMs,
  );
  return {
    count,
    asked,
    wait: (seconds: number) => {
      nowMs += seconds * 1000;
    },
    players: async (): Promise<unknown> => JSON.parse((await count.current()).bytes.toString()),
  };
}

const health = (clients: unknown) => () => Response.json({ ok: true, rooms: 1, clients });

it('sums the relays that answer and leaves out a silent or malformed one', async () => {
  expect(await relays({ [EU]: health(5), [NA]: health(2), [AP]: health(1) }).players()).toEqual({
    players: 8,
  });
  expect(await relays({ [EU]: health(5), [NA]: health('many') }).players()).toEqual({ players: 5 });
  expect(await relays({ [EU]: health(0), [AP]: () => new Response(OVERSIZED) }).players()).toEqual({
    players: 0,
  });
  expect(await relays({ [EU]: () => new Response('', { status: 503 }) }).players()).toEqual({
    players: null,
  });
});

it('asks the relays once for requests that arrive together and again only when the count is old', async () => {
  const { asked, players, wait } = relays({ [EU]: health(3) });
  await Promise.all([players(), players()]);
  wait(ONLINE_MAX_AGE_SECONDS - 1);
  await players();
  expect(asked).toEqual([EU, NA, AP]);
  wait(1);
  await players();
  expect(asked).toHaveLength(6);
});

it('serves the count to every origin before any catalogue sync', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'on-api-online-'));
  const store = new DataStore(dir);
  await store.init();
  const { count } = relays({ [EU]: health(4) });
  const server = await startApiServer({ port: 0, host: '127.0.0.1', store, online: count });
  try {
    const response = await fetch(`http://127.0.0.1:${server.port}/v1/online`);
    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe(`public, max-age=${ONLINE_MAX_AGE_SECONDS}`);
    expect(response.headers.get('access-control-allow-origin')).toBe('*');
    expect(await response.json()).toEqual({ players: 4 });
  } finally {
    await server.close();
    await rm(dir, { recursive: true, force: true });
  }
});
