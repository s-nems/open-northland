import { PlayerAccount, type RememberedName } from './account.js';
import { browserLink } from './browser-link.js';
import { ApiClient } from './client.js';
import { desktopLink } from './desktop-link.js';
import { browserDoor, desktopDoor, landingDoor } from './outside.js';
import { landingPort } from './sign-in-landing.js';

/** The one connection of a page, in the menu and in a game alike. */
export interface PageApi {
  /** For any route; a module of its own holds the calls of each part of the server. */
  readonly client: ApiClient;
  readonly account: PlayerAccount;
}

const NAME_KEY = 'open-northland.account-name';

const rememberedName: RememberedName = {
  read() {
    try {
      return window.localStorage.getItem(NAME_KEY);
    } catch {
      return null;
    }
  },
  write(name) {
    try {
      if (name === null) window.localStorage.removeItem(NAME_KEY);
      else window.localStorage.setItem(NAME_KEY, name);
    } catch {
      // Denied or full: the menu learns the name from the server at the next need.
    }
  },
};

function openPageApi(): PageApi {
  const shell = window.desktop?.account;
  if (shell !== undefined) {
    const client = new ApiClient(desktopLink(shell));
    const door = desktopDoor(client, shell);
    return {
      client,
      account: new PlayerAccount({ client, remembered: rememberedName, outside: async () => door }),
    };
  }
  const link = browserLink();
  const client = new ApiClient(link);
  // The sign-in is bound to a cookie of the server where those reach it, else to a secret of a page on the
  // player's own machine, which nobody else can stand at. Any other page has no safe way back.
  const outside = async () => {
    const transport = await link.transport().catch(() => null);
    if (transport === 'cookie') return browserDoor(client);
    const port = landingPort(window.location.href);
    return transport === 'token' && port !== null ? landingDoor(client, port) : null;
  };
  return { client, account: new PlayerAccount({ client, remembered: rememberedName, outside }) };
}

let page: PageApi | null = null;

export function pageApi(): PageApi {
  page ??= openPageApi();
  return page;
}
