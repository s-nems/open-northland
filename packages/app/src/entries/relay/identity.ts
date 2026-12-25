import { patchStoredSettings, readStoredSettings } from '@open-northland/client-shell/settings/store';
import { messages } from '@open-northland/i18n';
import { newToken } from '@open-northland/net-client';
import { type PlayerFlag, parseFlag, withFlag } from '@open-northland/net-protocol';

const tokens = new Map<string, string>();
/** The stored `netFlag` of a player who chose to show no flag. */
const NO_FLAG = 'none';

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

/** A reconnect secret belongs to one relay endpoint and to the account the player comes as, null by a nick
 *  alone; the display name and flag are shared across relays, and a player who never chose a name shows up
 *  under the catalog's default. */
export function relayIdentity(
  relayUrl: string,
  requestedNick: string | null,
  account: string | null = null,
): RelayIdentity {
  const token = storedToken(tokenKey(relayUrl, account));
  keepTabAccount(relayUrl, account);
  const nick = requestedNick?.trim() || readStoredSettings().netNick || messages().net.defaultNick;
  return { token, nick, ...withFlag(storedFlag() ?? undefined) };
}

/** Whether `token` is what this browser goes to the relay with as `account`, null by a nick alone. */
export function isOwnToken(relayUrl: string, account: string | null, token: string): boolean {
  const key = tokenKey(relayUrl, account);
  try {
    return (tokens.get(key) ?? window.localStorage.getItem(key)) === token;
  } catch {
    return false;
  }
}

/** Whom this tab last went to the relay as, for the game it reloads: somebody else may have signed in on this
 *  machine since. */
export function reloadedIdentity(relayUrl: string, requestedNick: string | null): RelayIdentity {
  return relayIdentity(relayUrl, requestedNick, tabAccount(relayUrl));
}

/** The developer entry's identity: a nick the URL names gets a secret of its own, so two tabs of one
 *  browser play as two people and a reload rejoins as the same one. The menu's name is left alone. */
export function devRelayIdentity(relayUrl: string, urlNick: string | null): RelayIdentity {
  const nick = urlNick?.trim() ?? '';
  if (nick.length === 0) return relayIdentity(relayUrl, null);
  return {
    token: storedToken(`${tokenKey(relayUrl)}#${nick}`),
    nick,
    ...withFlag(storedFlag() ?? undefined),
  };
}

function endpoint(relayUrl: string): string {
  const url = new URL(relayUrl);
  return `${url.origin}${url.pathname}`;
}

function tokenKey(relayUrl: string, account: string | null = null): string {
  return `open-northland.relay-token:${endpoint(relayUrl)}${account === null ? '' : `@${account}`}`;
}

const tabAccountKey = (relayUrl: string): string => `open-northland.relay-account:${endpoint(relayUrl)}`;

function keepTabAccount(relayUrl: string, account: string | null): void {
  try {
    if (account === null) window.sessionStorage.removeItem(tabAccountKey(relayUrl));
    else window.sessionStorage.setItem(tabAccountKey(relayUrl), account);
  } catch {
    // Without storage a reload has no token to come back with either.
  }
}

function tabAccount(relayUrl: string): string | null {
  try {
    return window.sessionStorage.getItem(tabAccountKey(relayUrl));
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
