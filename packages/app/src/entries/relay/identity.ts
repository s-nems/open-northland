import { patchStoredSettings, readStoredSettings } from '@open-northland/client-shell/settings/store';
import { messages } from '@open-northland/i18n';
import { newToken } from '@open-northland/net-client';
import { type PlayerFlag, parseFlag, withFlag } from '@open-northland/net-protocol';
import { ownToken } from '../../net/own-token.js';
import type { StartedGame } from '../../net/started-game.js';

const tokens = new Map<string, string>();
/** The stored `netFlag` of a player who chose to show no flag. */
const NO_FLAG = 'none';
/** How long a reloaded page waits for the one before it to let its token go. A design value. */
const RELOAD_PATIENCE_MS = 1000;

export interface RelayIdentity {
  readonly token: string;
  readonly nick: string;
  readonly flag?: PlayerFlag;
}

/** The flag the player last chose, null for a choice of none; undefined while they never chose. */
export function storedFlag(): PlayerFlag | null | undefined {
  const { netFlag } = readStoredSettings();
  if (netFlag === NO_FLAG) return null;
  if (netFlag === null) return undefined;
  // Anything else the relay would refuse counts as no choice.
  try {
    return parseFlag({ flag: netFlag }, 'netFlag').flag;
  } catch {
    return undefined;
  }
}

/** The player's flag from now on, on every relay; none when absent. */
export function rememberFlag(flag: PlayerFlag | undefined): void {
  patchStoredSettings({ netFlag: flag ?? NO_FLAG });
}

/** The nick the player typed, for every server that goes by one. */
export function rememberNick(nick: string): void {
  patchStoredSettings({ netNick: nick });
}

/** Whom this page goes to an official relay as: `account`, null by a nick alone. */
export interface PageIdentity extends RelayIdentity {
  readonly account: string | null;
}

/** The player on a server of their own. The reconnect secret belongs to that server and is the same on every page of
 *  the browser; the display name and flag are shared across relays, and a player who never chose a name shows up
 *  under the catalog's default. */
export function relayIdentity(relayUrl: string, requestedNick: string | null): RelayIdentity {
  return { token: storedToken(tokenKey(relayUrl)), ...shownAs(requestedNick) };
}

/** The player on an official relay, by a token that is this page's alone and stays with it through a reload. A page
 *  of another account gets another token, and so does a copied tab, which finds the one it was copied from
 *  alive. */
export async function pageIdentity(
  relayUrl: string,
  requestedNick: string | null,
  account: string | null,
): Promise<PageIdentity> {
  const before = tabSelf(relayUrl);
  let token = before?.account === account ? before.token : newToken();
  if (!(await ownToken(token, RELOAD_PATIENCE_MS))) {
    token = newToken();
    await ownToken(token);
  }
  goBy({ relay: relayUrl, account, token });
  return { token, account, ...shownAs(requestedNick) };
}

/** Has this page go to the relay of `game` for the seat it holds there, whose token the page has made its own. */
export function goBy({ relay, account, token }: StartedGame): void {
  try {
    window.sessionStorage.setItem(selfKey(relay), JSON.stringify({ account, token }));
  } catch {
    // Without storage each connection comes as one more player.
  }
}

/** Whom this tab was on the relay before its reload: somebody else may have signed in on this machine since. Null
 *  while another page has gone on as the same player, as the one a copied tab was copied from. */
export async function reloadedIdentity(
  relayUrl: string,
  requestedNick: string | null,
): Promise<RelayIdentity | PageIdentity | null> {
  const self = tabSelf(relayUrl);
  if (self === null) return relayIdentity(relayUrl, requestedNick);
  if (!(await ownToken(self.token, RELOAD_PATIENCE_MS))) return null;
  return { ...self, ...shownAs(requestedNick) };
}

/** The developer entry's identity: a nick the URL names gets a secret of its own, so two tabs of one
 *  browser play as two people and a reload rejoins as the same one. The menu's name is left alone. */
export function devRelayIdentity(relayUrl: string, urlNick: string | null): RelayIdentity {
  const nick = urlNick?.trim() ?? '';
  if (nick.length === 0) return relayIdentity(relayUrl, null);
  return { token: storedToken(`${tokenKey(relayUrl)}#${nick}`), ...shownAs(nick) };
}

function shownAs(requestedNick: string | null): Pick<RelayIdentity, 'nick' | 'flag'> {
  const nick = requestedNick?.trim() || readStoredSettings().netNick || messages().net.defaultNick;
  return { nick, ...withFlag(storedFlag() ?? undefined) };
}

function endpoint(relayUrl: string): string {
  const url = new URL(relayUrl);
  return `${url.origin}${url.pathname}`;
}

const tokenKey = (relayUrl: string): string => `open-northland.relay-token:${endpoint(relayUrl)}`;
const selfKey = (relayUrl: string): string => `open-northland.relay-self:${endpoint(relayUrl)}`;

/** Whom this tab last went to the official relay as; null for any other relay. */
function tabSelf(relayUrl: string): Pick<PageIdentity, 'account' | 'token'> | null {
  try {
    const kept: unknown = JSON.parse(window.sessionStorage.getItem(selfKey(relayUrl)) ?? 'null');
    if (typeof kept !== 'object' || kept === null || !('token' in kept) || !('account' in kept)) return null;
    const { token, account } = kept;
    if (typeof token !== 'string' || (account !== null && typeof account !== 'string')) return null;
    return { token, account };
  } catch {
    return null;
  }
}

function storedToken(key: string): string {
  let token = tokens.get(key);
  try {
    token ??= window.localStorage.getItem(key) ?? undefined;
  } catch {
    // Storage denial still permits reconnects within this document.
  }
  token ??= newToken();
  tokens.set(key, token);
  try {
    window.localStorage.setItem(key, token);
  } catch {
    // The document keeps the identity when storage is unavailable.
  }
  return token;
}
