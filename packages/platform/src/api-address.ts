/** Where the game's server is: the map catalogue, bug reports, accounts and ranked play. */

declare const __API_URL__: string | null;

/** The server a build talks to unless `ON_API_URL` or `?api=` names another. */
export const DEFAULT_API_URL = 'https://api.opennorthland.org';

export const API_PARAM = 'api';
const WEB_PROTOCOLS: readonly string[] = ['http:', 'https:'];
const HEALTH_PATH = '/healthz';
/** A server that has not answered by then is no candidate for the fastest. */
const HEALTH_TIMEOUT_MS = 8000;

/** An http(s) origin and path without the trailing slash, or null for anything else. */
export function apiBase(raw: string | null | undefined): string | null {
  if (raw === null || raw === undefined || raw.trim() === '') return null;
  try {
    const url = new URL(raw.trim());
    if (!WEB_PROTOCOLS.includes(url.protocol) || url.search !== '' || url.hash !== '') return null;
    return url.toString().replace(/\/+$/, '');
  } catch {
    return null;
  }
}

/** The addresses a setting names, split by commas: several ways to one server, its own address first and
 *  proxies nearer to distant players after it. What is no web address is left out. */
export function apiBases(raw: string | null | undefined): readonly string[] {
  return [...new Set((raw ?? '').split(',').flatMap((one) => apiBase(one) ?? []))];
}

/** The addresses the build's `ON_API_URL` names, none without one. */
export function buildApis(): readonly string[] {
  return apiBases(typeof __API_URL__ === 'string' ? __API_URL__ : null);
}

/** The addresses the page's `?api=` names, none without one. */
export function namedApis(search: string = window.location.search): readonly string[] {
  return apiBases(new URLSearchParams(search).get(API_PARAM));
}

/**
 * Browser harnesses drive the game under automation; whatever runs there reaches a live server only
 * when the URL names one with `param`.
 */
export function automationWithoutServer(
  param: string,
  search: string = window.location.search,
  webdriver: boolean = navigator.webdriver,
): boolean {
  return webdriver && apiBases(new URLSearchParams(search).get(param)).length === 0;
}

/** Every address of the server: what this run names, then the build's `ON_API_URL`, then the production one. */
export function apiAddresses(named: readonly string[]): readonly [string, ...string[]] {
  const [main = DEFAULT_API_URL, ...others] = [named, buildApis()].find(({ length }) => length > 0) ?? [];
  return [main, ...others];
}

/** The names a browser takes for the machine it runs on. */
const LOOPBACK_HOSTS: readonly string[] = ['localhost', '127.0.0.1', '[::1]'];

export function onLoopback(address: string): boolean {
  return LOOPBACK_HOSTS.includes(new URL(address).hostname);
}

/**
 * The first server `?api=` names that must not learn who the player is, or null. Anybody can write a link to
 * the game, so a server gets passwords and sessions only when the build names it, or when the page and the
 * server both run on the player's own machine, as in development.
 */
export function foreignApi(
  search: string = window.location.search,
  page: string = window.location.href,
): string | null {
  const own = apiAddresses([]);
  const local = onLoopback(page);
  return namedApis(search).find((base) => !own.includes(base) && !(local && onLoopback(base))) ?? null;
}

/** Whether both addresses lead to one server. Only the build's word counts for two different ones. */
export function sameApi(one: string, other: string): boolean {
  const own = apiAddresses([]);
  return one === other || (own.includes(one) && own.includes(other));
}

interface Race {
  /** The addresses that ran it. */
  readonly between: string;
  readonly winner: Promise<string>;
  won: string | null;
}
let race: Race | null = null;

/** The server's address this page uses: the fastest one once `fastestApi` knows it, the first until then. */
export function apiBaseUrl(search: string = window.location.search): string {
  const addresses = apiAddresses(namedApis(search));
  return (race?.between === addresses.join() ? race.won : null) ?? addresses[0];
}

async function answersHealth(base: string): Promise<void> {
  const response = await fetch(base + HEALTH_PATH, {
    credentials: 'omit',
    cache: 'no-store',
    signal: AbortSignal.timeout(HEALTH_TIMEOUT_MS),
  });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
}

/**
 * The address whose health check answers first, asked once and kept, so a player far from the server
 * goes through the proxy nearest to them. With one address, or under automation without a named server,
 * nothing is asked; when none answers it is the first, and the next call asks again.
 */
export function fastestApi(
  search: string = window.location.search,
  healthy: (base: string) => Promise<void> = answersHealth,
): Promise<string> {
  const addresses = apiAddresses(namedApis(search));
  if (addresses.length === 1 || automationWithoutServer(API_PARAM, search)) {
    return Promise.resolve(addresses[0]);
  }
  const between = addresses.join();
  if (race?.between === between) return race.winner;
  const mine: Race = {
    between,
    won: null,
    winner: Promise.any(addresses.map((base) => healthy(base).then(() => base))).then(
      (won) => {
        mine.won = won;
        return won;
      },
      () => {
        if (race === mine) race = null;
        return addresses[0];
      },
    ),
  };
  race = mine;
  return mine.winner;
}

/** `base` stopped answering: the next `fastestApi` looks for another. */
export function apiStoppedAnswering(base: string): void {
  if (race?.won === base) race = null;
}
