import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { apiConfigFromEnvironment, parseSyncInterval } from '../src/config.js';

const MS_PER_HOUR = 3_600_000;
const SIX_HOURS = 6;

describe('apiConfigFromEnvironment', () => {
  it('reads and validates the report settings', () => {
    const { reports } = apiConfigFromEnvironment(
      {
        ON_API_REPORTS_DIR: '/reports',
        API_TRUST_FORWARDED_FOR: '1',
        API_REPORT_ORIGINS: 'https://Game.Example, app://game',
        API_REPORT_IP_HOURLY: '3',
      },
      '/checkout',
    );
    expect(reports).toMatchObject({
      dir: resolve('/reports'),
      trustForwardedFor: true,
      origins: ['https://game.example', 'app://game'],
      limits: { ipReportsPerHour: 3 },
    });
    expect(() => apiConfigFromEnvironment({ API_TRUST_FORWARDED_FOR: 'yes' }, '/')).toThrow(
      /API_TRUST_FORWARDED_FOR/,
    );
    expect(() => apiConfigFromEnvironment({ API_REPORT_ORIGINS: 'https://game.example/path' }, '/')).toThrow(
      /API_REPORT_ORIGINS/,
    );
    expect(() => apiConfigFromEnvironment({ API_REPORT_MAX_STORED: '0' }, '/')).toThrow(
      /API_REPORT_MAX_STORED/,
    );
  });

  it('reads and validates the account settings, apart from those of the reports', () => {
    const { accounts, reports } = apiConfigFromEnvironment(
      { ON_API_DB_DIR: 'accounts', API_ORIGINS: 'https://Game.Example', API_COOKIE_DOMAIN: 'Example.org' },
      '/checkout',
    );
    expect(accounts).toEqual({
      enabled: false,
      dbDir: resolve('/checkout', 'accounts'),
      origins: ['https://game.example'],
      cookieDomain: 'example.org',
      trustForwardedFor: false,
      outside: null,
      mail: null,
    });
    expect(reports.origins).not.toContain('https://game.example');
    for (const domain of ['https://example.org', '.example.org', 'org', 'example.org; Secure']) {
      expect(() => apiConfigFromEnvironment({ API_COOKIE_DOMAIN: domain }, '/')).toThrow(/API_COOKIE_DOMAIN/);
    }
    const cookies = (domain: string) =>
      apiConfigFromEnvironment({ API_PUBLIC_URL: 'https://api.example.org', API_COOKIE_DOMAIN: domain }, '/')
        .accounts.cookieDomain;
    for (const domain of ['example.org', 'api.example.org']) expect(cookies(domain)).toBe(domain);
    for (const domain of ['example.net', 'pi.example.org', 'eu.api.example.org']) {
      expect(() => cookies(domain)).toThrow(/does not cover api\.example\.org/);
    }
    expect(() => apiConfigFromEnvironment({ API_ORIGINS: '*' }, '/')).toThrow(/API_ORIGINS/);
  });

  it('sets up a way in or mail only from settings that are complete', () => {
    const discord = { API_DISCORD_CLIENT_ID: '123', API_DISCORD_CLIENT_SECRET: 'secret' };
    const url = { API_PUBLIC_URL: 'https://api.example/' };
    const mail = { API_MAIL_KEY: 'key', API_MAIL_FROM: 'The Game <codes@game.example>' };
    const on = { API_ACCOUNTS: 'on', ...discord, ...url, ...mail };
    const { accounts } = apiConfigFromEnvironment(on, '/');
    expect(accounts.outside).toEqual({
      publicUrl: 'https://api.example',
      clients: { discord: { clientId: '123', clientSecret: 'secret' } },
    });
    expect(accounts.mail).toEqual({ key: 'key', from: 'The Game <codes@game.example>' });
    const refused = [
      [{ ...url, API_GOOGLE_CLIENT_ID: '123' }, /API_GOOGLE_CLIENT_SECRET/],
      [discord, /API_PUBLIC_URL/],
      [{ ...discord, API_PUBLIC_URL: 'http://api.example' }, /API_PUBLIC_URL/],
      [{ ...discord, API_PUBLIC_URL: 'https://api.example/v1' }, /API_PUBLIC_URL/],
      [{ API_MAIL_KEY: 'key' }, /API_MAIL_FROM/],
      [{ ...mail, API_MAIL_FROM: 'The Game' }, /API_MAIL_FROM/],
      [{ ...mail, API_MAIL_TO_LOG: '1' }, /API_MAIL_TO_LOG and API_MAIL_KEY/],
    ] as const;
    for (const [env, message] of refused) {
      expect(() => apiConfigFromEnvironment(env, '/')).toThrow(message);
    }
  });

  it('has accounts only when it is told so, and then no way in that is left over', () => {
    const mail = { API_MAIL_KEY: 'key', API_MAIL_FROM: 'codes@game.example' };
    const accounts = (env: Record<string, string>) => apiConfigFromEnvironment(env, '/').accounts;
    expect(accounts({ API_ACCOUNTS: 'on' })).toMatchObject({ enabled: true, mail: null });
    expect(accounts({ API_ACCOUNTS: 'on', API_MAIL_TO_LOG: '1' }).mail).toBe('log');
    expect(accounts(mail)).toMatchObject({ enabled: false, mail: null });
    expect(() => accounts({ API_ACCOUNTS: 'off', API_MAIL_KEY: 'key' })).toThrow(/API_MAIL_FROM/);
    expect(() => accounts({ API_ACCOUNTS: '1' })).toThrow(/API_ACCOUNTS must be on or off/);
  });

  it('reads and validates the environment', () => {
    const config = apiConfigFromEnvironment(
      {
        PORT: '9001',
        HOST: '127.0.0.1',
        ON_API_DATA_DIR: '/data',
        ON_API_UPSTREAM: 'http://localhost:1337/',
        API_RELAYS: 'wss://relay.example, ws://127.0.0.1:8787',
        API_BUILD: 'abc',
        API_GAME_VERSION: '0.8.0',
        API_CONVERT_CONCURRENCY: '3',
        API_CONVERT_TIMEOUT_SECONDS: '30',
      },
      '/checkout',
    );
    expect(config).toMatchObject({
      port: 9001,
      host: '127.0.0.1',
      dataDir: resolve('/data'),
      upstream: 'http://localhost:1337',
      relayHealthUrls: ['https://relay.example/healthz', 'http://127.0.0.1:8787/healthz'],
      build: 'abc',
      gameVersion: '0.8.0',
      convertConcurrency: 3,
      convertTimeoutMs: 30_000,
    });
    expect(() => apiConfigFromEnvironment({ API_RELAYS: 'https://relay.example' }, '/')).toThrow(
      /API_RELAYS/,
    );
    expect(() => apiConfigFromEnvironment({ API_CONVERT_TIMEOUT_SECONDS: '0' }, '/')).toThrow(
      /API_CONVERT_TIMEOUT_SECONDS/,
    );
    expect(() => apiConfigFromEnvironment({ API_CONVERT_TIMEOUT_SECONDS: '601' }, '/')).toThrow(
      /API_CONVERT_TIMEOUT_SECONDS/,
    );
    expect(() => apiConfigFromEnvironment({ PORT: '70000' }, '/')).toThrow(/PORT/);
    expect(() => apiConfigFromEnvironment({ API_GAME_VERSION: 'v0.8.0' }, '/')).toThrow(/API_GAME_VERSION/);
    expect(() => apiConfigFromEnvironment({ API_CONVERT_CONCURRENCY: '0' }, '/')).toThrow(
      /API_CONVERT_CONCURRENCY/,
    );
    expect(() => apiConfigFromEnvironment({ ON_API_UPSTREAM: 'ftp://x' }, '/')).toThrow(/ON_API_UPSTREAM/);
    expect(() => apiConfigFromEnvironment({ ON_API_UPSTREAM: 'https://user:secret@x' }, '/')).toThrow(
      /credentials/,
    );
  });
});

describe('the settings of ranked play', () => {
  const KEYS = ['A', 'B'].map((letter) => letter.repeat(43));
  const ranked = (env: Record<string, string>) => apiConfigFromEnvironment(env, '/srv').ranked;

  it('needs none of them', () => {
    expect(ranked({})).toEqual({
      relays: [],
      recordingsDir: resolve('/srv/.api-recordings'),
      maxRecordingsBytes: null,
      notices: null,
      reruns: null,
    });
  });

  it('reads the relays, the limit of the recordings and the chat to tell', () => {
    const url = 'https://chat.example/hook';
    const read = ranked({
      API_RANKED_RELAYS: `eu=eu,wss://eu.example/relay,${KEYS[0]}; hk = ap , wss://hk.example , ${KEYS[1]};`,
      ON_API_RECORDINGS_DIR: '/recordings',
      API_RANKED_MAX_RECORDINGS_BYTES: '1000',
      RANKED_NOTICE_URL: url,
      RANKED_NOTICE_LANGUAGE: 'en',
    });
    expect(read).toEqual({
      relays: [
        { id: 'eu', region: 'eu', url: 'wss://eu.example/relay', publicKey: KEYS[0] },
        { id: 'hk', region: 'ap', url: 'wss://hk.example', publicKey: KEYS[1] },
      ],
      recordingsDir: resolve('/recordings'),
      maxRecordingsBytes: 1000,
      notices: { url, language: 'en' },
      reruns: null,
    });
  });

  it('runs matches again once it knows the game of the web, within limits', () => {
    expect(
      ranked({ API_RANKED_CONTENT_URL: 'https://game.example/', ON_API_DATA_DIR: 'data' }).reruns,
    ).toEqual({
      contentUrl: 'https://game.example',
      cacheDir: resolve('/srv/data/ranked-content'),
      memoryMb: 1024,
      timeoutMs: 1_800_000,
    });
    for (const raw of [
      'game.example',
      'ftp://game.example',
      'https://me:key@game.example',
      'https://a.example/?b',
    ]) {
      expect(() => ranked({ API_RANKED_CONTENT_URL: raw }), raw).toThrow(/API_RANKED_CONTENT_URL/);
    }
  });

  it.each([
    ['eu'],
    [`eu=moon,wss://eu.example,${KEYS[0]}`],
    [`eu=eu,https://eu.example,${KEYS[0]}`],
    ['eu=eu,wss://eu.example,short'],
    [`EU 1=eu,wss://eu.example,${KEYS[0]}`],
    [`eu=eu,wss://a.example,${KEYS[0]};eu=eu,wss://b.example,${KEYS[1]}`],
    [`eu=eu,wss://a.example,${KEYS[0]};na=na,wss://b.example,${KEYS[0]}`],
    [`eu=eu,wss://a.example,${KEYS[0]};na=na,WSS://A.example/,${KEYS[1]}`],
    [`eu=eu,ws://eu.example,${KEYS[0]}`],
    [`eu=eu,wss://eu.example/?a=b,${KEYS[0]}`],
  ])('refuses the relays %s', (raw) => {
    expect(() => ranked({ API_RANKED_RELAYS: raw })).toThrow(/API_RANKED_RELAYS/);
  });

  it('refuses a chat it could not tell, without repeating the address', () => {
    expect(() => ranked({ RANKED_NOTICE_LANGUAGE: 'xx' })).toThrow(/RANKED_NOTICE_LANGUAGE/);
    expect(() => ranked({ RANKED_NOTICE_URL: 'http://chat.example/secret' })).toThrow(
      /^RANKED_NOTICE_URL must be an https:\/\/ URL$/,
    );
  });
});

describe('parseSyncInterval', () => {
  it('accepts seconds or one unit', () => {
    expect(parseSyncInterval('21600')).toBe(SIX_HOURS * MS_PER_HOUR);
    expect(parseSyncInterval('6h')).toBe(SIX_HOURS * MS_PER_HOUR);
    expect(parseSyncInterval('360m')).toBe(SIX_HOURS * MS_PER_HOUR);
    expect(parseSyncInterval('1d')).toBe(4 * SIX_HOURS * MS_PER_HOUR);
  });

  it('refuses garbage and intervals out of range', () => {
    expect(() => parseSyncInterval('soon')).toThrow(/API_SYNC_INTERVAL/);
    expect(() => parseSyncInterval('5s')).toThrow(/API_SYNC_INTERVAL/);
    expect(() => parseSyncInterval('30d')).toThrow(/API_SYNC_INTERVAL/);
    expect(() => parseSyncInterval('1.5h')).toThrow(/API_SYNC_INTERVAL/);
  });
});
