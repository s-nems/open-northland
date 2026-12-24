import { PlayerAccount, type RememberedName } from './account.js';
import { browserLink } from './browser-link.js';
import { ApiClient } from './client.js';
import { desktopLink } from './desktop-link.js';
import { browserDoor, desktopDoor } from './outside.js';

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
  const door = browserDoor(client);
  // The sign-in is bound to a cookie of the server, so it works only where cookies reach it.
  const outside = async () => {
    const transport = await link.transport().catch(() => null);
    return transport === 'cookie' ? door : null;
  };
  return { client, account: new PlayerAccount({ client, remembered: rememberedName, outside }) };
}

let page: PageApi | null = null;

export function pageApi(): PageApi {
  page ??= openPageApi();
  return page;
}
