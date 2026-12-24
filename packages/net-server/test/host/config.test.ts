import { MAX_RELAY_BUILD_LENGTH } from '@open-northland/net-protocol';
import { relayConfigFromEnvironment } from '@open-northland/net-server';
import { describe, expect, it } from 'vitest';

describe('relay configuration from the environment', () => {
  it('reads what is set and normalises the public URL', () => {
    expect(
      relayConfigFromEnvironment({
        PORT: '9000',
        HOST: '127.0.0.1',
        RELAY_PUBLIC_URL: 'wss://relay.example.org',
        RELAY_MAX_ROOMS: '8',
        RELAY_MAX_CONNECTIONS: '32',
        RELAY_ADMISSIONS_PER_SECOND: '4',
        RELAY_BUILD: 'abc1234',
        RELAY_HALL_FILE: '/data/hall.json',
        RELAY_RANKED_API: 'https://api.example.org/',
        RELAY_RANKED_ID: 'eu',
        RELAY_RANKED_DIR: '/data/ranked',
      }),
    ).toEqual({
      port: 9000,
      host: '127.0.0.1',
      publicUrl: 'wss://relay.example.org/',
      maxRooms: 8,
      maxConnections: 32,
      admissionsPerSecond: 4,
      build: 'abc1234',
      hallFile: '/data/hall.json',
      ranked: { api: 'https://api.example.org', id: 'eu', dir: '/data/ranked' },
    });
  });

  it('hosts no ranked games unless all of their settings are there', () => {
    expect(relayConfigFromEnvironment({}).ranked).toBeNull();
    expect(() =>
      relayConfigFromEnvironment({ RELAY_RANKED_API: 'https://api.example.org', RELAY_RANKED_ID: 'eu' }),
    ).toThrow(/RELAY_RANKED_DIR/);
  });

  it('speaks to the accounts server without TLS on loopback alone', () => {
    const ranked = (RELAY_RANKED_API: string) =>
      relayConfigFromEnvironment({ RELAY_RANKED_API, RELAY_RANKED_ID: 'eu', RELAY_RANKED_DIR: '/data' })
        .ranked;
    expect(ranked('http://127.0.0.1:8790')?.api).toBe('http://127.0.0.1:8790');
    for (const address of ['http://api.example.org', 'https://user:word@api.example.org', 'api.example.org'])
      expect(() => ranked(address)).toThrow(/RELAY_RANKED_API/);
  });

  it('refuses a value the relay could not run with, by name', () => {
    expect(() => relayConfigFromEnvironment({ PORT: '70000' })).toThrow(/PORT must be an integer/);
    expect(() => relayConfigFromEnvironment({ PORT: '80x' })).toThrow(/PORT/);
    expect(() => relayConfigFromEnvironment({ RELAY_MAX_ROOMS: '0' })).toThrow(/RELAY_MAX_ROOMS/);
    expect(() => relayConfigFromEnvironment({ RELAY_MAX_CONNECTIONS: '0' })).toThrow(/RELAY_MAX_CONNECTIONS/);
    expect(() => relayConfigFromEnvironment({ RELAY_ADMISSIONS_PER_SECOND: '0' })).toThrow(
      /RELAY_ADMISSIONS_PER_SECOND/,
    );
    expect(() => relayConfigFromEnvironment({ RELAY_PUBLIC_URL: 'https://relay.example.org' })).toThrow(
      /RELAY_PUBLIC_URL must be a ws:\/\/ or wss:\/\/ URL/,
    );
    expect(() => relayConfigFromEnvironment({ RELAY_PUBLIC_URL: 'not a url' })).toThrow(/RELAY_PUBLIC_URL/);
    expect(() =>
      relayConfigFromEnvironment({
        RELAY_RANKED_API: 'https://api.example.org',
        RELAY_RANKED_ID: 'E U',
        RELAY_RANKED_DIR: '/data',
      }),
    ).toThrow(/RELAY_RANKED_ID/);
    expect(() => relayConfigFromEnvironment({ RELAY_BUILD: 'x'.repeat(MAX_RELAY_BUILD_LENGTH + 1) })).toThrow(
      /RELAY_BUILD/,
    );
  });
});
