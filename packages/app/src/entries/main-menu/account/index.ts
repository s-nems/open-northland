import type { PlayerAccount } from '@open-northland/client-shell/api/account';
import { pageApi } from '@open-northland/client-shell/api/page';
import type { Account } from '@open-northland/data';
import { messages } from '@open-northland/i18n';
import { node } from '../dom.js';
import { openAccount } from './manage.js';
import { openSignIn } from './sign-in.js';

/** The sign-in window on screen, which every action that needs an account waits for alike. */
let asking: Promise<Account | null> | null = null;

/**
 * The player's account, for an action that needs one: at once when they are signed in, else after the
 * sign-in window over the menu of `anchor`. Null when they closed it, and the action is called off.
 */
export async function requireAccount(
  anchor: HTMLElement,
  account: PlayerAccount = pageApi().account,
): Promise<Account | null> {
  if (account.current) return account.current;
  asking ??= openSignIn(anchor, account).finally(() => {
    asking = null;
  });
  return asking;
}

/** The button of the multiplayer screen: the player's name, which opens their account, or the sign-in. A
 *  server without accounts leaves it out. */
export function accountButton(account: PlayerAccount = pageApi().account) {
  const copy = messages().account;
  const element = node('button', 'main-menu__ghost account-button');
  element.type = 'button';
  const show = (): void => {
    const { name } = account;
    element.replaceChildren(name === null ? copy.signIn : node('bdi', '', name));
    element.title = name === null ? '' : copy.title;
  };
  let opening = false;
  element.addEventListener('click', async () => {
    if (opening) return;
    opening = true;
    // A name of last time may belong to a session that ended since.
    if (account.name !== null) await account.signedIn();
    opening = false;
    if (account.name === null) await requireAccount(element, account);
    else openAccount(element, account);
  });
  const stop = account.subscribe(() => {
    show();
    if (account.offered !== undefined) element.hidden = !account.offered;
  });
  show();
  // The sign-in waits for the server's word, so that it does not come and go; a name of last time does not.
  element.hidden = account.name === null;
  void account.features().then((asked) => {
    // A server that does not answer is the sign-in window's to explain.
    element.hidden = asked.ok && !asked.value.accounts;
  });
  // Only a player who had an account here is asked after.
  if (account.name !== null) void account.signedIn();
  return { element, dispose: stop };
}
