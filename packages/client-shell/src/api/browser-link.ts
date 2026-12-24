import type { SessionTransport } from '@open-northland/data';
import {
  API_PARAM,
  apiStoppedAnswering,
  automationWithoutServer,
  fastestApi,
} from '@open-northland/platform/api-address';
import { readSessionToken } from '@open-northland/platform/session-token';
import type { ApiLink, ApiReply, ApiRequest } from './client.js';

/** Longer than a server takes that has a queue of passwords to check. */
const REQUEST_TIMEOUT_MS = 20_000;
/** Of the tab and gone with it: a page whose server is on another site has no safer place. */
const TOKEN_KEY = 'open-northland.account-token';
const LOOPBACK_HOSTS: readonly string[] = ['localhost', '127.0.0.1', '[::1]'];
/** `game.example.org` and `api.example.org` are one site. Right for the plain domains the game is hosted
 *  under, not for a public suffix of two labels. */
const SITE_LABELS = 2;
const IP_ADDRESS = /^(?:[\d.]+|\[.*\])$/;

const siteOf = (host: string): string =>
  IP_ADDRESS.test(host) ? host : host.split('.').slice(-SITE_LABELS).join('.');

/** Whether the browser keeps the server's session cookie and sends it from this page: over TLS within one
 *  site, and without it only on the player's own machine. */
export function cookiesReach(page: string, api: string): boolean {
  const from = new URL(page);
  const to = new URL(api);
  if (from.protocol !== to.protocol) return false;
  if (to.protocol === 'https:') return siteOf(from.hostname) === siteOf(to.hostname);
  return from.hostname === to.hostname && LOOPBACK_HOSTS.includes(to.hostname);
}

export interface BrowserLinkEnv {
  readonly fetch: typeof fetch;
  /** The page's own address. */
  readonly page: string;
  /** The server's address, chosen anew when it stopped answering. */
  readonly base: () => Promise<string>;
  readonly storage: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> | null;
}

/** The page's own storage; null where the browser denies it. */
function tabStorage(): Storage | null {
  try {
    return window.sessionStorage;
  } catch {
    return null;
  }
}

const browserEnv = (): BrowserLinkEnv => ({
  async fetch(input, init) {
    if (automationWithoutServer(API_PARAM)) throw new Error('no server named for a browser under automation');
    return fetch(input, init);
  },
  page: window.location.href,
  base: () => fastestApi(),
  storage: tabStorage(),
});

/** Straight from the page. The session is a cookie no script can read, or, where that does not reach the
 *  server, a token held for as long as the tab is open. */
export function browserLink(env: BrowserLinkEnv = browserEnv()): ApiLink {
  /** Stands in for the storage a browser denies. */
  let held: string | null = null;
  const readToken = (): string | null => env.storage?.getItem(TOKEN_KEY) ?? held;
  const keepToken = (token: string | null): void => {
    held = token;
    try {
      if (token === null) env.storage?.removeItem(TOKEN_KEY);
      else env.storage?.setItem(TOKEN_KEY, token);
    } catch {
      // A full storage: the token lasts as long as the page.
    }
  };

  const ask = async (
    base: string,
    { method, path, body }: ApiRequest,
    credentials: RequestCredentials,
    token: string | null = null,
  ): Promise<ApiReply> => {
    const headers = {
      ...(body === undefined ? {} : { 'content-type': 'application/json' }),
      ...(token === null ? {} : { authorization: `Bearer ${token}` }),
    };
    let response: Response;
    try {
      response = await env.fetch(base + path, {
        method,
        headers,
        credentials,
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
    } catch (error) {
      apiStoppedAnswering(base);
      throw error;
    }
    const text = await response.text();
    return text === ''
      ? { status: response.status }
      : { status: response.status, body: JSON.parse(text) as unknown };
  };

  return {
    transport: async (): Promise<SessionTransport> =>
      cookiesReach(env.page, await env.base()) ? 'cookie' : 'token',
    read: async (request) => ask(await env.base(), request, 'omit'),
    async send(request) {
      const base = await env.base();
      if (cookiesReach(env.page, base)) return ask(base, request, 'include');
      const sent = readToken();
      const { reply, token } = readSessionToken(request.path, await ask(base, request, 'omit', sent));
      // A late answer about an older session says nothing about the one that began since.
      if (token !== undefined && (token !== null || readToken() === sent)) keepToken(token);
      return reply;
    },
  };
}
