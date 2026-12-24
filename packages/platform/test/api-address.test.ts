import { afterEach, describe, expect, it } from 'vitest';
import {
  apiBase,
  apiBaseUrl,
  apiStoppedAnswering,
  automationWithoutServer,
  DEFAULT_API_URL,
  fastestApi,
  foreignApi,
  sameApi,
} from '../src/api-address.js';

const MAIN = 'https://main.example.org';
const NEARER = 'https://nearer.example.org';
const BOTH = `?api=${MAIN},${NEARER}`;

afterEach(() => {
  apiStoppedAnswering(MAIN);
  apiStoppedAnswering(NEARER);
});

describe('the address of the game server', () => {
  it('takes ?api= over the default and refuses what is not a web address', () => {
    expect(apiBase('http://127.0.0.1:8790/')).toBe('http://127.0.0.1:8790');
    expect(apiBase('https://api.example.org/base//')).toBe('https://api.example.org/base');
    expect(apiBase('file:///etc')).toBeNull();
    expect(apiBase('https://x.org/?a=1')).toBeNull();
    expect(apiBase('')).toBeNull();
    expect(apiBaseUrl('?api=http%3A%2F%2F127.0.0.1%3A8790')).toBe('http://127.0.0.1:8790');
    expect(apiBaseUrl('?api=javascript:alert(1)')).toBe(DEFAULT_API_URL);
    expect(apiBaseUrl('')).toBe(DEFAULT_API_URL);
  });

  it('counts a list of addresses as a named server under automation', () => {
    expect(automationWithoutServer('api', BOTH, true)).toBe(false);
    expect(automationWithoutServer('api', '', true)).toBe(true);
  });

  it('asks nothing when there is one address', async () => {
    const refuse = () => Promise.reject(new Error('asked'));
    await expect(fastestApi(`?api=${MAIN}`, refuse)).resolves.toBe(MAIN);
  });

  it('uses the first address until the fastest healthy one is known, then that one', async () => {
    const never = new Promise<void>(() => undefined);
    const fastest = fastestApi(BOTH, (base) => (base === MAIN ? never : Promise.resolve()));
    expect(apiBaseUrl(BOTH)).toBe(MAIN);
    await expect(fastest).resolves.toBe(NEARER);
    expect(apiBaseUrl(BOTH)).toBe(NEARER);
    apiStoppedAnswering(NEARER);
    expect(apiBaseUrl(BOTH)).toBe(MAIN);
  });

  it('falls back to the first address when none answers, and asks again next time', async () => {
    await expect(fastestApi(BOTH, () => Promise.reject(new Error('down')))).resolves.toBe(MAIN);
    await expect(
      fastestApi(BOTH, (base) => (base === MAIN ? Promise.reject() : Promise.resolve())),
    ).resolves.toBe(NEARER);
  });

  it('names the server of a link that must not learn who the player is', () => {
    const game = 'https://game.example.org/';
    const local = 'http://localhost:5173/';
    expect(foreignApi('', game)).toBeNull();
    expect(foreignApi(`?api=${DEFAULT_API_URL.toUpperCase()}/`, game)).toBeNull();
    expect(foreignApi(`?api=${MAIN}`, game)).toBe(MAIN);
    // One foreign address among the game's own would win the race for the fastest.
    expect(foreignApi(`?api=${DEFAULT_API_URL},${MAIN}`, game)).toBe(MAIN);
    for (const alike of [
      `http://${new URL(DEFAULT_API_URL).host}`,
      `${DEFAULT_API_URL}.example.org`,
      `${DEFAULT_API_URL}@example.org`,
      `${DEFAULT_API_URL}/other`,
      `${DEFAULT_API_URL}:8443`,
    ]) {
      expect(foreignApi(`?api=${alike}`, game), alike).not.toBeNull();
    }
    // Development: page and server on one machine. A link to the real game cannot point it at one.
    expect(foreignApi('?api=http://127.0.0.1:8790', local)).toBeNull();
    expect(foreignApi('?api=http://127.0.0.1.example.org', local)).not.toBeNull();
    expect(foreignApi('?api=http://127.0.0.1:8790', game)).toBe('http://127.0.0.1:8790');
  });

  it('takes two addresses for one server only when the build names both', () => {
    expect(sameApi(MAIN, MAIN)).toBe(true);
    expect(sameApi(MAIN, NEARER)).toBe(false);
    expect(sameApi(DEFAULT_API_URL, MAIN)).toBe(false);
  });
});
