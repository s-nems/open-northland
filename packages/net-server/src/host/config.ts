import { MAX_RELAY_ID_LENGTH, parseRelayBuild } from '@open-northland/net-protocol';
import { DEFAULT_MAX_ROOMS } from '../relay/relay.js';
import { DEFAULT_ADMISSIONS_PER_SECOND, DEFAULT_MAX_CONNECTIONS } from './socket-budget.js';

export const DEFAULT_PORT = 8765;
const MAX_PORT = 65535;
/** The names this machine answers to: the only hosts an address without TLS may name. */
const LOOPBACK_HOSTS: readonly string[] = ['127.0.0.1', '[::1]', 'localhost'];
const RELAY_ID = /^[a-z0-9-]+$/;

export type Environment = Readonly<Record<string, string | undefined>>;

/** What makes an official relay, one that hosts ranked games. */
export interface RankedConfig {
  /** The accounts server's address, without a trailing slash. */
  readonly api: string;
  /** The name that server and the players know this relay by, such as `eu`. */
  readonly id: string;
  /** The directory of the relay's key and of the matches the server has yet to take. */
  readonly dir: string;
}

/** What a deployment sets; the address, the public URL and the build are reported as unknown when
 *  unset, the rest defaults. */
export interface RelayConfig {
  readonly port: number;
  /** The address to bind; null binds every interface. */
  readonly host: string | null;
  /** The `ws://` or `wss://` address clients reach this relay at, once a proxy stands in front. */
  readonly publicUrl: string | null;
  readonly maxRooms: number;
  readonly maxConnections: number;
  /** New WebSockets admitted per second across the process once a full `maxConnections` burst is spent. */
  readonly admissionsPerSecond: number;
  /** The build this image came from, for the health endpoint. */
  readonly build: string | null;
  /** Where the hall's chat and recent players survive a restart; null keeps them in memory only. */
  readonly hallFile: string | null;
  /** Null on a relay without ranked games. */
  readonly ranked: RankedConfig | null;
}

function setting(env: Environment, name: string): string | null {
  const raw = env[name];
  return raw === undefined || raw.trim() === '' ? null : raw.trim();
}

function integerSetting(env: Environment, name: string, fallback: number, min: number, max: number): number {
  const raw = setting(env, name);
  if (raw === null) return fallback;
  const value = /^\d+$/.test(raw) ? Number(raw) : Number.NaN;
  if (!Number.isInteger(value) || value < min || value > max) {
    throw new Error(`${name} must be an integer from ${min} to ${max}, got ${raw}`);
  }
  return value;
}

function urlSetting(env: Environment, name: string): string | null {
  const raw = setting(env, name);
  if (raw === null) return null;
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new Error(`${name} must be a ws:// or wss:// URL, got ${raw}`);
  }
  if (url.protocol !== 'ws:' && url.protocol !== 'wss:') {
    throw new Error(`${name} must be a ws:// or wss:// URL, got ${raw}`);
  }
  return url.toString();
}

/** The build clients read in `welcome`, so it must pass their parser. */
function buildSetting(env: Environment, name: string): string | null {
  const raw = setting(env, name);
  return raw === null ? null : parseRelayBuild(raw, name);
}

/** All three settings or none: a relay that lacks one would look official and lose its matches. */
function rankedSettings(env: Environment): RankedConfig | null {
  const api = setting(env, 'RELAY_RANKED_API');
  const id = setting(env, 'RELAY_RANKED_ID');
  const dir = setting(env, 'RELAY_RANKED_DIR');
  if (api === null && id === null && dir === null) return null;
  if (api === null || id === null || dir === null)
    throw new Error('ranked games need RELAY_RANKED_API, RELAY_RANKED_ID and RELAY_RANKED_DIR together');
  if (id.length > MAX_RELAY_ID_LENGTH || !RELAY_ID.test(id))
    throw new Error(
      `RELAY_RANKED_ID must be 1 to ${MAX_RELAY_ID_LENGTH} lower-case letters, digits and hyphens, got ${id}`,
    );
  return { api: apiAddress(api), id, dir };
}

/** Results and proofs of accounts travel to this address, so it is `https` anywhere but on this machine. */
function apiAddress(raw: string): string {
  const refused = new Error(
    `RELAY_RANKED_API must be an https:// address, or http:// on loopback, got ${raw}`,
  );
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw refused;
  }
  const secure =
    url.protocol === 'https:' || (url.protocol === 'http:' && LOOPBACK_HOSTS.includes(url.hostname));
  if (!secure || url.username !== '' || url.password !== '' || url.search !== '' || url.hash !== '')
    throw refused;
  return `${url.origin}${url.pathname}`.replace(/\/+$/, '');
}

export function relayConfigFromEnvironment(env: Environment): RelayConfig {
  return {
    port: integerSetting(env, 'PORT', DEFAULT_PORT, 0, MAX_PORT),
    host: setting(env, 'HOST'),
    publicUrl: urlSetting(env, 'RELAY_PUBLIC_URL'),
    maxRooms: integerSetting(env, 'RELAY_MAX_ROOMS', DEFAULT_MAX_ROOMS, 1, Number.MAX_SAFE_INTEGER),
    maxConnections: integerSetting(env, 'RELAY_MAX_CONNECTIONS', DEFAULT_MAX_CONNECTIONS, 1, 65535),
    admissionsPerSecond: integerSetting(
      env,
      'RELAY_ADMISSIONS_PER_SECOND',
      DEFAULT_ADMISSIONS_PER_SECOND,
      1,
      65535,
    ),
    build: buildSetting(env, 'RELAY_BUILD'),
    hallFile: setting(env, 'RELAY_HALL_FILE'),
    ranked: rankedSettings(env),
  };
}
