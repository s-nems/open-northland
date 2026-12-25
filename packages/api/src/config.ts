import { join, resolve } from 'node:path';
import {
  emailAddress,
  OUTSIDE_LOGINS,
  RANKED_REGIONS,
  REPORT_UPLOAD_LIMITS,
  relayAddressKey,
} from '@open-northland/data';
import {
  MAX_OFFICIAL_RELAYS,
  MAX_RELAY_URL_LENGTH,
  parseOfficialKey,
  parseRelayId,
} from '@open-northland/net-protocol';
import type { ClientCredentials } from './auth/outside/provider.js';
import type { OutsideLoginsConfig } from './auth/outside/providers.js';
import type { MailConfig } from './mail/resend.js';
import type { OfficialRelay } from './ranked/link/relays.js';
import type { NoticesConfig } from './ranked/notices/notices.js';
import { NOTICE_LANGUAGES } from './ranked/notices/texts.js';
import type { RankedServiceConfig, RerunsConfig } from './ranked/service.js';

export const DEFAULT_PORT = 8790;
const MAX_PORT = 65535;
const DEFAULT_UPSTREAM = 'https://api.culturesnation.pl';
/** The official relays, which the game lists in `network/server/regions.ts`. */
const DEFAULT_RELAYS = [
  'wss://relay-eu.opennorthland.org',
  'wss://relay-na.opennorthland.org',
  'wss://relay-ap.opennorthland.org',
] as const;
const RELAY_HEALTH_PATH = '/healthz';
/** Relative to the directory the server starts in, which `npm run api` makes the checkout root. */
const DEFAULT_DATA_DIR = '.api-data';
/** A separate volume from the data dir, so a deploy's data snapshot never copies player reports. */
const DEFAULT_REPORTS_DIR = '.api-reports';
/** A third volume: the accounts are backed up and restored apart from the rest. */
const DEFAULT_DB_DIR = '.api-db';
/** A fourth: recordings outgrow the accounts by far and need no backup as often. */
const DEFAULT_RECORDINGS_DIR = '.api-recordings';
/** The web game and the desktop shell's page; a loopback http origin is always allowed besides. */
const DEFAULT_ORIGINS = ['https://game.opennorthland.org', 'app://game'] as const;

const SECONDS_PER_UNIT = { s: 1, m: 60, h: 3600, d: 86_400 } as const;
type IntervalUnit = keyof typeof SECONDS_PER_UNIT;
const DEFAULT_SYNC_INTERVAL_SECONDS = 6 * SECONDS_PER_UNIT.h;
/** Shorter intervals would only load the upstream: its catalogue changes a few times a week. */
const MIN_SYNC_INTERVAL_SECONDS = SECONDS_PER_UNIT.m;
/** Below the 2^31 ms a Node timer accepts. */
const MAX_SYNC_INTERVAL_SECONDS = 7 * SECONDS_PER_UNIT.d;
const MS_PER_SECOND = 1000;
const DEFAULT_CONVERT_CONCURRENCY = 1;
/** Concurrent archive downloads and isolated conversion workers. */
const MAX_CONVERT_CONCURRENCY = 8;
const DEFAULT_CONVERT_TIMEOUT_SECONDS = 120;
const MAX_CONVERT_TIMEOUT_SECONDS = 600;
const KIB = 1024;
export const MIB = KIB * KIB;
const GIB = KIB * MIB;
/** Bounds of the report limits a deployment may set: wide enough to tune, never unbounded. */
const MAX_REPORT_BODY_BYTES = 64 * MIB;
/** Twice the default addendum: the shape check's value budget grows with the inflated cap, and an
 *  upload whose decode outgrows the decode process's heap is refused as too complex. */
const MAX_REPORT_INFLATED_BYTES = 32 * MIB;
const MAX_REPORT_RATE = 100_000;
const MAX_REPORT_STORE_BYTES = 1024 * GIB;
const MAX_REPORT_STORE_COUNT = 10_000_000;
const MAX_RECORDINGS_BYTES = 1024 * GIB;
/** Within the data directory: what the re-runs read of the game's web host can be read again. */
const RANKED_CONTENT_DIR = 'ranked-content';
/** Twice what a match of 100 minutes took. */
const DEFAULT_RERUN_MEMORY_MB = 1024;
const MAX_RERUN_MEMORY_MB = 16 * KIB;
const DEFAULT_RERUN_TIMEOUT_MINUTES = 30;
const MAX_RERUN_TIMEOUT_MINUTES = 240;
const ORIGIN = /^[a-z][a-z0-9+.-]*:\/\/[^/\s?#]+$/;
/** A host name of at least two labels: browsers refuse a cookie for a whole top-level domain. */
const DOMAIN = /^(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z][a-z0-9-]*[a-z0-9]$/;

/** Report limits and their defaults: setting name, default, and the largest value accepted. */
const REPORT_LIMIT_SETTINGS = {
  maxReportBytes: ['API_REPORT_MAX_BYTES', REPORT_UPLOAD_LIMITS.report.bytes, MAX_REPORT_BODY_BYTES],
  maxAddendumBytes: [
    'API_REPORT_ADDENDUM_MAX_BYTES',
    REPORT_UPLOAD_LIMITS.addendum.bytes,
    MAX_REPORT_BODY_BYTES,
  ],
  maxReportInflatedBytes: [
    'API_REPORT_MAX_INFLATED_BYTES',
    REPORT_UPLOAD_LIMITS.report.inflatedBytes,
    MAX_REPORT_INFLATED_BYTES,
  ],
  maxAddendumInflatedBytes: [
    'API_REPORT_ADDENDUM_MAX_INFLATED_BYTES',
    REPORT_UPLOAD_LIMITS.addendum.inflatedBytes,
    MAX_REPORT_INFLATED_BYTES,
  ],
  ipReportsPerHour: ['API_REPORT_IP_HOURLY', 6, MAX_REPORT_RATE],
  ipReportsPerDay: ['API_REPORT_IP_DAILY', 20, MAX_REPORT_RATE],
  ipAddendaPerHour: ['API_REPORT_IP_ADDENDA_HOURLY', 6, MAX_REPORT_RATE],
  uploadsPerHour: ['API_REPORT_GLOBAL_HOURLY', 200, MAX_REPORT_RATE],
  /** Bytes of every upload in an hour: its compressed body, or the files it decoded to when larger. */
  uploadBytesPerHour: ['API_REPORT_GLOBAL_HOURLY_BYTES', 256 * MIB, MAX_REPORT_STORE_BYTES],
  /** One client's share of those bytes, so a few clients cannot spend the hour's budget for everyone. */
  ipUploadBytesPerHour: ['API_REPORT_IP_HOURLY_BYTES', 16 * MIB, MAX_REPORT_STORE_BYTES],
  fingerprintPerDay: ['API_REPORT_FINGERPRINT_DAILY', 10, MAX_REPORT_RATE],
  maxStoredBytes: ['API_REPORT_MAX_STORED_BYTES', 2 * GIB, MAX_REPORT_STORE_BYTES],
  maxStoredReports: ['API_REPORT_MAX_STORED', 20_000, MAX_REPORT_STORE_COUNT],
} as const satisfies Record<string, readonly [string, number, number]>;

export type ReportLimits = { readonly [K in keyof typeof REPORT_LIMIT_SETTINGS]: number };

export interface ReportsConfig {
  /** Absolute path of the directory the report store writes. */
  readonly dir: string;
  /** Key the limiter on `X-Forwarded-For` instead of the socket address: set only behind a proxy
   *  that overwrites it. */
  readonly trustForwardedFor: boolean;
  /** Exact origins a browser may post a report from, lowercase. */
  readonly origins: readonly string[];
  readonly limits: ReportLimits;
}

export interface AccountsConfig {
  /** Whether anybody can have an account and sign in; without accounts no ranked match can start either. */
  readonly enabled: boolean;
  /** Absolute path of the directory holding the database. */
  readonly dbDir: string;
  /** Exact origins whose pages may sign in and use an account, lowercase. */
  readonly origins: readonly string[];
  /** The domain the web game's session cookie is shared below; null keeps it to the server's host. */
  readonly cookieDomain: string | null;
  /** As in `ReportsConfig`. */
  readonly trustForwardedFor: boolean;
  /** The other services players may sign in through; null without any, or without accounts. */
  readonly outside: OutsideLoginsConfig | null;
  /** How mail with codes goes out, `log` into the server's log alone; null sends none, as does a server
   *  without accounts. */
  readonly mail: MailConfig | 'log' | null;
}

export type Environment = Readonly<Record<string, string | undefined>>;

/** What a deployment sets; the address and the build are reported as unknown when unset, the rest
 *  defaults. */
export interface ApiConfig {
  readonly port: number;
  /** The address to bind; null binds every interface. */
  readonly host: string | null;
  /** Absolute path of the directory holding the catalogue, the raw pages and the thumbnails. */
  readonly dataDir: string;
  /** Origin of the culturesnation.pl Strapi API, without a trailing slash. */
  readonly upstream: string;
  /** The health addresses of the relays whose players `/v1/online` counts. */
  readonly relayHealthUrls: readonly string[];
  readonly syncIntervalMs: number;
  /** Catalogue files downloaded and converted at once. */
  readonly convertConcurrency: number;
  /** Wall-clock budget of one conversion worker, including startup. */
  readonly convertTimeoutMs: number;
  /** The build this image came from, for the health endpoint. */
  readonly build: string | null;
  /** The game release whose content version the image converts maps for; null names none. */
  readonly gameVersion: string | null;
  readonly reports: ReportsConfig;
  readonly accounts: AccountsConfig;
  readonly ranked: RankedServiceConfig;
}

function setting(env: Environment, name: string): string | null {
  const raw = env[name];
  return raw === undefined || raw.trim() === '' ? null : raw.trim();
}

/** A release as the game names itself: a semantic version without the tag's `v`. */
const RELEASE_VERSION = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/;

function gameVersionSetting(env: Environment): string | null {
  const raw = setting(env, 'API_GAME_VERSION');
  if (raw !== null && !RELEASE_VERSION.test(raw))
    throw new Error(`API_GAME_VERSION must be a release version like 1.2.3, got ${raw}`);
  return raw;
}

function portSetting(env: Environment): number {
  const raw = setting(env, 'PORT');
  if (raw === null) return DEFAULT_PORT;
  const value = /^\d+$/.test(raw) ? Number(raw) : Number.NaN;
  if (!Number.isInteger(value) || value > MAX_PORT) {
    throw new Error(`PORT must be an integer from 0 to ${MAX_PORT}, got ${raw}`);
  }
  return value;
}

function upstreamSetting(env: Environment): string {
  const raw = setting(env, 'ON_API_UPSTREAM') ?? DEFAULT_UPSTREAM;
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new Error(`ON_API_UPSTREAM must be an http:// or https:// URL, got ${raw}`);
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new Error(`ON_API_UPSTREAM must be an http:// or https:// URL, got ${raw}`);
  }
  if (url.username !== '' || url.password !== '') {
    throw new Error('ON_API_UPSTREAM must not contain credentials');
  }
  return url.origin;
}

/** Relays as the game addresses them, `ws:` or `wss:`; each serves its health over HTTP at the same host. */
function relayHealthSetting(env: Environment): readonly string[] {
  const raw = setting(env, 'API_RELAYS');
  const relays = raw === null ? DEFAULT_RELAYS : raw.split(',').map((relay) => relay.trim());
  return relays.map((relay) => {
    const url = URL.canParse(relay) ? new URL(relay) : null;
    if (url === null || (url.protocol !== 'ws:' && url.protocol !== 'wss:') || url.host === '')
      throw new Error(`API_RELAYS must list ws:// or wss:// addresses, got ${relay}`);
    return `${url.protocol === 'wss:' ? 'https' : 'http'}://${url.host}${RELAY_HEALTH_PATH}`;
  });
}

function integerSetting(env: Environment, name: string, fallback: number, max: number): number {
  const raw = setting(env, name);
  if (raw === null) return fallback;
  const value = /^\d+$/.test(raw) ? Number(raw) : Number.NaN;
  if (!Number.isSafeInteger(value) || value < 1 || value > max) {
    throw new Error(`${name} must be an integer from 1 to ${max}, got ${raw}`);
  }
  return value;
}

function flagSetting(env: Environment, name: string): boolean {
  const raw = setting(env, name);
  if (raw === null || raw === '0') return false;
  if (raw === '1') return true;
  throw new Error(`${name} must be 0 or 1, got ${raw}`);
}

/** Off until the operator asks for it: an update must not begin to take names and passwords by itself, before
 *  there are terms and a privacy note to read. */
function accountsSetting(env: Environment): boolean {
  const name = 'API_ACCOUNTS';
  const raw = setting(env, name) ?? 'off';
  if (raw !== 'on' && raw !== 'off') throw new Error(`${name} must be on or off, got ${raw}`);
  return raw === 'on';
}

function originsSetting(env: Environment, name: string): readonly string[] {
  const raw = setting(env, name);
  if (raw === null) return DEFAULT_ORIGINS;
  const origins = raw
    .split(',')
    .map((origin) => origin.trim().toLowerCase())
    .filter((origin) => origin !== '');
  for (const origin of origins) {
    if (!ORIGIN.test(origin)) {
      throw new Error(`${name} must list origins like scheme://host[:port], got ${origin}`);
    }
  }
  return origins;
}

function reportsConfig(env: Environment, cwd: string): ReportsConfig {
  const limit = (key: keyof ReportLimits): number => {
    const [name, fallback, max] = REPORT_LIMIT_SETTINGS[key];
    return integerSetting(env, name, fallback, max);
  };
  return {
    dir: resolve(cwd, setting(env, 'ON_API_REPORTS_DIR') ?? DEFAULT_REPORTS_DIR),
    trustForwardedFor: flagSetting(env, 'API_TRUST_FORWARDED_FOR'),
    origins: originsSetting(env, 'API_REPORT_ORIGINS'),
    limits: {
      maxReportBytes: limit('maxReportBytes'),
      maxAddendumBytes: limit('maxAddendumBytes'),
      maxReportInflatedBytes: limit('maxReportInflatedBytes'),
      maxAddendumInflatedBytes: limit('maxAddendumInflatedBytes'),
      ipReportsPerHour: limit('ipReportsPerHour'),
      ipReportsPerDay: limit('ipReportsPerDay'),
      ipAddendaPerHour: limit('ipAddendaPerHour'),
      uploadsPerHour: limit('uploadsPerHour'),
      uploadBytesPerHour: limit('uploadBytesPerHour'),
      ipUploadBytesPerHour: limit('ipUploadBytesPerHour'),
      fingerprintPerDay: limit('fingerprintPerDay'),
      maxStoredBytes: limit('maxStoredBytes'),
      maxStoredReports: limit('maxStoredReports'),
    },
  };
}

function cookieDomainSetting(env: Environment): string | null {
  const domain = setting(env, 'API_COOKIE_DOMAIN')?.toLowerCase() ?? null;
  if (domain !== null && !DOMAIN.test(domain)) {
    throw new Error(`API_COOKIE_DOMAIN must be a domain like example.org, got ${domain}`);
  }
  return domain;
}

/** Two settings of use only together: null without either, an error with one alone. */
function settingPair(env: Environment, first: string, second: string): readonly [string, string] | null {
  const pair = [setting(env, first), setting(env, second)] as const;
  if (pair[0] !== null && pair[1] !== null) return [pair[0], pair[1]];
  if (pair[0] === pair[1]) return null;
  throw new Error(`${first} and ${second} must be set together`);
}

const LOOPBACK_HOST = /^(?:localhost|127\.0\.0\.1|\[::1\])$/;

/** The address the other services send browsers back to. */
function publicUrlSetting(env: Environment): string | null {
  const raw = setting(env, 'API_PUBLIC_URL');
  if (raw === null) return null;
  const url = URL.canParse(raw) ? new URL(raw) : null;
  const secure =
    url?.protocol === 'https:' || (url?.protocol === 'http:' && LOOPBACK_HOST.test(url.hostname));
  if (url === null || !secure || (raw !== url.origin && raw !== `${url.origin}/`)) {
    throw new Error(`API_PUBLIC_URL must be an address like https://api.example.org, got ${raw}`);
  }
  return url.origin;
}

/** Browsers drop a cookie for a domain its sender is not in, so nobody could sign in. */
function refuseForeignCookies(domain: string | null, publicUrl: string | null): void {
  if (domain === null || publicUrl === null) return;
  const { hostname } = new URL(publicUrl);
  if (hostname !== domain && !hostname.endsWith(`.${domain}`)) {
    throw new Error(`API_COOKIE_DOMAIN ${domain} does not cover ${hostname}, the host of API_PUBLIC_URL`);
  }
}

function outsideLoginsConfig(env: Environment, publicUrl: string | null): OutsideLoginsConfig | null {
  const clients = OUTSIDE_LOGINS.flatMap((name): [string, ClientCredentials][] => {
    const prefix = `API_${name.toUpperCase()}_CLIENT`;
    const pair = settingPair(env, `${prefix}_ID`, `${prefix}_SECRET`);
    return pair === null ? [] : [[name, { clientId: pair[0], clientSecret: pair[1] }]];
  });
  if (clients.length === 0) return null;
  if (publicUrl === null) throw new Error('API_PUBLIC_URL is needed for sign-in through other services');
  return { publicUrl, clients: Object.fromEntries(clients) };
}

/** `address`, or `Name <address>`. */
const SENDER = /^(?:[^<>"\r\n]+ <([^<>\s]+)>|([^<>\s]+))$/;

function mailConfig(env: Environment): MailConfig | 'log' | null {
  const pair = settingPair(env, 'API_MAIL_KEY', 'API_MAIL_FROM');
  const toLog = flagSetting(env, 'API_MAIL_TO_LOG');
  if (toLog && pair !== null) throw new Error('API_MAIL_TO_LOG and API_MAIL_KEY exclude each other');
  if (pair === null) return toLog ? 'log' : null;
  const [key, from] = pair;
  const sender = SENDER.exec(from);
  if (emailAddress(sender?.[1] ?? sender?.[2] ?? '') === null) {
    throw new Error(`API_MAIL_FROM must be an address, or a name and <address>, got ${from}`);
  }
  return { key, from };
}

function accountsConfig(env: Environment, cwd: string): AccountsConfig {
  const cookieDomain = cookieDomainSetting(env);
  const publicUrl = publicUrlSetting(env);
  refuseForeignCookies(cookieDomain, publicUrl);
  const enabled = accountsSetting(env);
  // Read in any case, so that a mistake shows before the accounts are switched on.
  const outside = outsideLoginsConfig(env, publicUrl);
  const mail = mailConfig(env);
  return {
    enabled,
    dbDir: resolve(cwd, setting(env, 'ON_API_DB_DIR') ?? DEFAULT_DB_DIR),
    origins: originsSetting(env, 'API_ORIGINS'),
    cookieDomain,
    trustForwardedFor: flagSetting(env, 'API_TRUST_FORWARDED_FOR'),
    outside: enabled ? outside : null,
    mail: enabled ? mail : null,
  };
}

/** `eu=eu,wss://relay.example.org,<key>;na=...`: the relays that may play ranked matches, each with its
 *  region, the address players join it at and the public key it logs at start. */
function relaysSetting(env: Environment): readonly OfficialRelay[] {
  const name = 'API_RANKED_RELAYS';
  const entries = (setting(env, name) ?? '')
    .split(';')
    .map((entry) => entry.trim())
    .filter((entry) => entry !== '');
  const relays = entries.map((entry): OfficialRelay => {
    const [, id, asked, url, key] =
      /^([^=]*)=([^,]*),([^,]*),([^,]*)$/.exec(entry)?.map((part) => part.trim()) ?? [];
    const region = RANKED_REGIONS.find((known) => known === asked);
    if (region === undefined || url === undefined || !isRelayUrl(url)) {
      throw new Error(
        `${name} must list relays like eu=eu,wss://relay.example.org,<public key>, the region one of ${RANKED_REGIONS.join(', ')}, got ${entry}`,
      );
    }
    return { id: parseRelayId(id, name), region, url, publicKey: parseOfficialKey(key, `${name} ${id}`) };
  });
  if (relays.length > MAX_OFFICIAL_RELAYS) throw new Error(`${name} lists more than ${MAX_OFFICIAL_RELAYS}`);
  const parts = {
    relay: relays.map(({ id }) => id),
    key: relays.map(({ publicKey }) => publicKey),
    address: relays.map(({ url }) => relayAddressKey(url)),
  };
  for (const [part, values] of Object.entries(parts)) {
    if (new Set(values).size < relays.length) throw new Error(`${name} names one ${part} twice`);
  }
  return relays;
}

/** Players hand their tickets to whoever answers there, so only this machine goes without TLS. */
function isRelayUrl(raw: string): boolean {
  if (relayAddressKey(raw) === null || raw.length > MAX_RELAY_URL_LENGTH) return false;
  const { protocol, hostname } = new URL(raw);
  return protocol === 'wss:' || LOOPBACK_HOST.test(hostname);
}

function noticesConfig(env: Environment): NoticesConfig | null {
  const url = setting(env, 'RANKED_NOTICE_URL');
  const raw = setting(env, 'RANKED_NOTICE_LANGUAGE') ?? NOTICE_LANGUAGES[0];
  const language = NOTICE_LANGUAGES.find((known) => known === raw);
  if (language === undefined) {
    throw new Error(`RANKED_NOTICE_LANGUAGE must be one of ${NOTICE_LANGUAGES.join(', ')}, got ${raw}`);
  }
  if (url === null) return null;
  const parsed = URL.canParse(url) ? new URL(url) : null;
  const loopback = parsed?.protocol === 'http:' && LOOPBACK_HOST.test(parsed.hostname);
  // Whoever has the address can post, so the message leaves it out.
  if (parsed?.protocol !== 'https:' && !loopback)
    throw new Error('RANKED_NOTICE_URL must be an https:// URL');
  return { url, language };
}

function rerunsConfig(env: Environment, dataDir: string): RerunsConfig | null {
  const name = 'API_RANKED_CONTENT_URL';
  const raw = setting(env, name);
  if (raw === null) return null;
  const url = URL.canParse(raw) ? new URL(raw) : null;
  const plain = url !== null && url.username === '' && url.password === '' && url.search === '';
  // Plain http is fine: the content is held to the fingerprints of the match.
  if (!plain || !['http:', 'https:'].includes(url.protocol) || url.hash !== '') {
    throw new Error(`${name} must be an http:// or https:// address, got ${raw}`);
  }
  return {
    contentUrl: url.href.replace(/\/+$/, ''),
    cacheDir: join(dataDir, RANKED_CONTENT_DIR),
    memoryMb: integerSetting(env, 'API_RANKED_RERUN_MEMORY_MB', DEFAULT_RERUN_MEMORY_MB, MAX_RERUN_MEMORY_MB),
    timeoutMs:
      integerSetting(
        env,
        'API_RANKED_RERUN_TIMEOUT_MINUTES',
        DEFAULT_RERUN_TIMEOUT_MINUTES,
        MAX_RERUN_TIMEOUT_MINUTES,
      ) *
      SECONDS_PER_UNIT.m *
      MS_PER_SECOND,
  };
}

function rankedConfig(env: Environment, cwd: string, dataDir: string): RankedServiceConfig {
  const limit = 'API_RANKED_MAX_RECORDINGS_BYTES';
  return {
    relays: relaysSetting(env),
    recordingsDir: resolve(cwd, setting(env, 'ON_API_RECORDINGS_DIR') ?? DEFAULT_RECORDINGS_DIR),
    maxRecordingsBytes:
      setting(env, limit) === null
        ? null
        : integerSetting(env, limit, MAX_RECORDINGS_BYTES, MAX_RECORDINGS_BYTES),
    notices: noticesConfig(env),
    reruns: rerunsConfig(env, dataDir),
  };
}

/** `API_SYNC_INTERVAL`: whole seconds (`21600`) or a number with one unit `s`, `m`, `h` or `d` (`6h`). */
export function parseSyncInterval(raw: string): number {
  const match = /^(\d+)\s*([smhd]?)$/i.exec(raw);
  const unit = (match?.[2] || 's').toLowerCase() as IntervalUnit;
  const seconds = match?.[1] === undefined ? Number.NaN : Number(match[1]) * SECONDS_PER_UNIT[unit];
  if (
    !Number.isInteger(seconds) ||
    seconds < MIN_SYNC_INTERVAL_SECONDS ||
    seconds > MAX_SYNC_INTERVAL_SECONDS
  ) {
    throw new Error(
      `API_SYNC_INTERVAL must be seconds or a number with s, m, h or d, from ${MIN_SYNC_INTERVAL_SECONDS} s to ${MAX_SYNC_INTERVAL_SECONDS} s, got ${raw}`,
    );
  }
  return seconds * MS_PER_SECOND;
}

export function apiConfigFromEnvironment(env: Environment, cwd: string): ApiConfig {
  const interval = setting(env, 'API_SYNC_INTERVAL');
  const dataDir = resolve(cwd, setting(env, 'ON_API_DATA_DIR') ?? DEFAULT_DATA_DIR);
  return {
    port: portSetting(env),
    host: setting(env, 'HOST'),
    dataDir,
    upstream: upstreamSetting(env),
    relayHealthUrls: relayHealthSetting(env),
    syncIntervalMs:
      interval === null ? DEFAULT_SYNC_INTERVAL_SECONDS * MS_PER_SECOND : parseSyncInterval(interval),
    convertConcurrency: integerSetting(
      env,
      'API_CONVERT_CONCURRENCY',
      DEFAULT_CONVERT_CONCURRENCY,
      MAX_CONVERT_CONCURRENCY,
    ),
    convertTimeoutMs:
      integerSetting(
        env,
        'API_CONVERT_TIMEOUT_SECONDS',
        DEFAULT_CONVERT_TIMEOUT_SECONDS,
        MAX_CONVERT_TIMEOUT_SECONDS,
      ) * MS_PER_SECOND,
    build: setting(env, 'API_BUILD'),
    gameVersion: gameVersionSetting(env),
    reports: reportsConfig(env, cwd),
    accounts: accountsConfig(env, cwd),
    ranked: rankedConfig(env, cwd, dataDir),
  };
}
