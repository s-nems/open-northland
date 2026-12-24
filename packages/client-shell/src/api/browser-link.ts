import type { SessionTransport } from '@open-northland/data';
import {
  API_PARAM,
  apiStoppedAnswering,
  automationWithoutServer,
  fastestApi,
  foreignApi,
  onLoopback,
  sameApi,
} from '@open-northland/platform/api-address';
import { readSessionToken } from '@open-northland/platform/session-token';
import { type ApiLink, type ApiReply, type ApiRequest, ForeignServerError } from './client.js';

/** Longer than a server takes that has a queue of passwords to check. */
const REQUEST_TIMEOUT_MS = 20_000;
/** Of the tab and gone with it: a page whose server is on another site has no safer place. */
const TOKEN_KEY = 'open-northland.account-token';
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
  return from.hostname === to.hostname && onLoopback(api);
}

export interface BrowserLinkEnv {
  readonly fetch: typeof fetch;
  /** The page's own address. */
  readonly page: string;
  /** The server's address, chosen anew when it stopped answering. */
  readonly base: () => Promise<string>;
  /** The server among those `base` chooses from that must not learn who the player is, or null. */
  readonly foreign: () => string | null;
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
  foreign: () => foreignApi(),
  storage: tabStorage(),
});

interface HeldToken {
  /** The address that gave it. */
  readonly server: string;
  readonly token: string;
}

function parseHeld(text: string | null): HeldToken | null {
  try {
    const raw: unknown = JSON.parse(text ?? 'null');
    if (typeof raw !== 'object' || raw === null) return null;
    const { server, token } = raw as Record<string, unknown>;
    return typeof server === 'string' && typeof token === 'string' ? { server, token } : null;
  } catch {
    return null;
  }
}

/** Straight from the page. The session is a cookie no script can read, or, where that does not reach the
 *  server, a token held for as long as the tab is open. */
export function browserLink(env: BrowserLinkEnv = browserEnv()): ApiLink {
  /** Stands in for the storage a browser denies. */
  let held: HeldToken | null = null;
  /** The token for the server at `base`. The tab may hold one of another server, which stays there. */
  const readToken = (base: string): string | null => {
    const kept = [parseHeld(env.storage?.getItem(TOKEN_KEY) ?? null), held];
    return kept.find((one) => one !== null && sameApi(one.server, base))?.token ?? null;
  };
  const keepToken = (next: HeldToken | null): void => {
    held = next;
    try {
      if (next === null) env.storage?.removeItem(TOKEN_KEY);
      else env.storage?.setItem(TOKEN_KEY, JSON.stringify(next));
    } catch {
      // A full storage: the token lasts as long as the page.
    }
  };

  /** The server's address for a request that says who the player is. */
  const trustedBase = async (): Promise<string> => {
    const foreign = env.foreign();
    if (foreign !== null) throw new ForeignServerError(foreign);
    return env.base();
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
        // A redirect would hand the password on to an address nobody chose.
        redirect: 'error',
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
      cookiesReach(env.page, await trustedBase()) ? 'cookie' : 'token',
    read: async (request) => ask(await env.base(), request, 'omit'),
    async send(request) {
      const base = await trustedBase();
      if (cookiesReach(env.page, base)) return ask(base, request, 'include');
      const sent = readToken(base);
      const { reply, token } = readSessionToken(request.path, await ask(base, request, 'omit', sent));
      // A late answer about an older session says nothing about the one that began since.
      if (typeof token === 'string') keepToken({ server: base, token });
      else if (token === null && sent !== null && readToken(base) === sent) keepToken(null);
      return reply;
    },
  };
}
