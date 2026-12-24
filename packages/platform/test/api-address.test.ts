import { afterEach, describe, expect, it } from 'vitest';
import {
  apiBase,
  apiBaseUrl,
  apiStoppedAnswering,
  automationWithoutServer,
  DEFAULT_API_URL,
  fastestApi,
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
    const slowMain = Promise.withResolvers<void>();
    const fastest = fastestApi(BOTH, (base) => (base === MAIN ? slowMain.promise : Promise.resolve()));
    expect(apiBaseUrl(BOTH)).toBe(MAIN);
    await expect(fastest).resolves.toBe(NEARER);
    slowMain.resolve();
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
});
