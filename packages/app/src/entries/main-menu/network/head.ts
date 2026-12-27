import { segControl } from '@open-northland/client-shell/settings/controls';
import { messages } from '@open-northland/i18n';
import type { PlayerFlag } from '@open-northland/net-protocol';
import { node, textButton } from '../dom.js';
import type { MenuScreen } from '../model.js';
import { screenHead } from '../screen-head.js';
import { flagBadge } from './flags/catalog.js';
import { ICON } from './icons.js';

/** The tabs of the screen: the lobby's games, or the season's ranking. */
export type NetworkTab = 'games' | 'ranking';

interface PlayerMenuDeps {
  readonly openProfile: () => void;
  readonly openAccount: () => void;
  readonly signOut: () => void;
  readonly nameServer: () => void;
  /** Off a server of one's own. */
  readonly leaveServer: () => void;
}

/** Whom the player goes by, null while they are on no server. */
interface ShownPlayer {
  readonly name: string;
  readonly flag: PlayerFlag | undefined;
  /** By their account, on the official servers. */
  readonly byAccount: boolean;
}

/** The player's name in the head, and what there is to do about them. */
function playerMenu({ openProfile, openAccount, signOut, nameServer, leaveServer }: PlayerMenuDeps) {
  const { account, network, ranking } = messages();
  const element = node('div', 'network-player');
  const button = node('button', 'network-player__button');
  button.type = 'button';
  button.setAttribute('aria-haspopup', 'true');
  const menu = node('div', 'network-player__menu menu-panel');
  menu.hidden = true;
  element.append(button, menu);
  let shown = '';

  function show(open: boolean): void {
    menu.hidden = !open;
    button.setAttribute('aria-expanded', String(open));
    if (open) document.addEventListener('pointerdown', outside, true);
    else document.removeEventListener('pointerdown', outside, true);
  }
  const outside = (event: PointerEvent): void => {
    if (!(event.target instanceof Node && element.contains(event.target))) show(false);
  };
  const item = (text: string, action: () => void, className = ''): HTMLButtonElement =>
    textButton(className, text, () => {
      show(false);
      button.focus();
      action();
    });
  const official = [
    item(ranking.ownProfile, openProfile),
    item(network.entry.account, openAccount),
    item(network.entry.ownServer, nameServer),
    item(account.signOut, signOut, 'is-apart'),
  ];
  const own = [item(network.entry.ownServer, nameServer), item(network.disconnect, leaveServer, 'is-apart')];
  button.addEventListener('click', () => show(menu.hidden !== false));
  element.addEventListener('keydown', (event) => {
    if (menu.hidden) return;
    const items = [...menu.querySelectorAll('button')];
    const at = items.findIndex((each) => each.matches(':focus'));
    if (event.key === 'ArrowDown') items[(at + 1) % items.length]?.focus();
    else if (event.key === 'ArrowUp') items.at(at <= 0 ? -1 : at - 1)?.focus();
    else return;
    event.preventDefault();
  });
  return {
    element,
    update(now: ShownPlayer | null): void {
      element.hidden = now === null;
      const key = JSON.stringify(now);
      if (now === null || key === shown) return;
      shown = key;
      const flag = flagBadge(now.flag);
      button.replaceChildren(...(flag === null ? [] : [flag]), node('bdi', '', now.name));
      button.insertAdjacentHTML('beforeend', ICON.down);
      menu.replaceChildren(...(now.byAccount ? official : own));
    },
    /** True when the menu was open and is now closed. */
    close(): boolean {
      if (menu.hidden) return false;
      show(false);
      button.focus();
      return true;
    },
    dispose: () => show(false),
  };
}

interface NetworkHeadDeps extends PlayerMenuDeps {
  readonly open: (screen: MenuScreen) => void;
  readonly onTab: (tab: NetworkTab) => void;
  /** The player has read the news. */
  readonly onRead: () => void;
}

/** The head of the screen outside a room: the way back, what the player has to know, the tabs and the player. */
export function networkHead(deps: NetworkHeadDeps) {
  const { network, ranking } = messages();
  const element = screenHead('multiplayer', deps.open);
  /** Holds the notice while the lobby or the ranking is on the screen. */
  const news = node('div', 'network-news');
  const cross = textButton('network-icon-button', '✕', deps.onRead);
  cross.setAttribute('aria-label', messages().account.close);
  news.append(cross);
  const tabs = segControl<NetworkTab>(
    [
      { id: 'games', label: network.games },
      { id: 'ranking', label: ranking.title },
    ],
    'games',
    deps.onTab,
    messages().mainMenu.screenTitles.multiplayer,
  );
  tabs.root.classList.add('network-head__tabs');
  const player = playerMenu(deps);
  const end = node('div', 'network-head__end');
  end.append(tabs.root, player.element);
  element.append(news, end);
  return {
    element,
    news,
    player,
    showTab: tabs.setActive,
  };
}
