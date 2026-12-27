import type { PlayerAccount } from '@open-northland/client-shell/api/account';
import { formatMessage, formatNumber, messages } from '@open-northland/i18n';
import { MAX_NICK_LENGTH } from '@open-northland/net-protocol';
import { linkButton } from '../../account/form.js';
import { accountPanel } from '../../account/panel.js';
import { signInSteps } from '../../account/sign-in.js';
import { node } from '../../dom.js';
import { watchOnlinePlayers } from '../../home/online.js';
import { nickField } from './nick-field.js';

/** What the way into the lobby asks a player for: a sign-in, or a nick where the server has no accounts. */
type EntryView = 'signIn' | 'nick';

interface NetworkEntryDeps {
  readonly player: PlayerAccount;
  readonly tell: (text: string) => void;
  /** Into the lobby by the nick typed here. */
  readonly enter: () => void;
  /** Asks for the address of a server of the player's own. */
  readonly nameServer: () => void;
  /** The server told whether it has accounts, or the sign-in is over. */
  readonly changed: () => void;
}

/** What multiplayer shows a player it cannot take into the lobby yet. */
export function networkEntry({ player, tell, enter, nameServer, changed }: NetworkEntryDeps) {
  const copy = messages().network;
  const element = node('div', 'network-entry');
  element.tabIndex = -1;
  /** Holds what the player has to know. */
  const news = node('div', 'network-entry__news');
  const online = node('p', 'network-entry__online network-muted');
  const foot = node('footer', 'menu-panel__foot network-entry__foot');
  foot.append(linkButton(copy.entry.ownAddress, nameServer));
  const signIn = accountPanel({ lead: online, notice: news, foot, closed: changed });

  let view: EntryView | null = null;
  let counting = new AbortController();
  let who: ReturnType<typeof nickField> | null = null;

  function nickForm(): HTMLElement {
    const mine = nickField(player);
    who = mine;
    const form = node('form', 'account-window is-panel menu-panel');
    const go = node('button', 'main-menu__primary', copy.entry.enter);
    const body = node('div', 'account-window__body');
    body.append(node('p', 'network-muted', copy.entry.accountsOff), mine.element, news, go);
    const title = node('header', 'account-window__head');
    title.append(node('h2', 'account-window__title', copy.entry.title));
    form.append(title, body, foot);
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      if (mine.take()) enter();
      else tell(formatMessage(copy.invalidNick, { max: MAX_NICK_LENGTH }));
    });
    return form;
  }
  function show(next: EntryView | null): void {
    if (next === view) return;
    counting.abort();
    if (view === 'signIn') signIn.dispose();
    view = next;
    who = null;
    if (next === 'nick') element.replaceChildren(nickForm());
    if (next !== 'signIn') return;
    counting = new AbortController();
    online.textContent = '';
    watchOnlinePlayers((players) => {
      online.textContent =
        players === null ? '' : formatMessage(messages().mainMenu.online, { count: formatNumber(players) });
    }, counting.signal);
    signIn.element.insertBefore(news, signIn.element.lastElementChild);
    signIn.element.append(foot);
    element.replaceChildren(signIn.element);
    signInSteps(signIn, player, copy.entry.title);
  }
  return {
    element,
    news,
    /** What the player is asked for before they can go to the lobby; null for one who can by their account. */
    asks(): EntryView | null {
      if (player.offered === undefined)
        void player.features().then((asked) => {
          if (asked.ok) changed();
        });
      if (player.offered === false) return 'nick';
      return player.name === null ? 'signIn' : null;
    },
    show,
    stepBack: (): boolean => view === 'signIn' && signIn.stepBack(),
    focus(): void {
      // Holds the keyboard for the form that the server's answer is still awaited for.
      element.focus();
      if (view === 'signIn') signIn.focus();
      else if (view === 'nick') who?.focus();
    },
    dispose: (): void => show(null),
  };
}
