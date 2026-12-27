import { editorEntry } from '@open-northland/client-shell/address/editor-address';
import type { MapContentTab } from './map-select/model.js';

export type MenuScreen =
  | 'main'
  | 'multiplayer'
  | 'newGame'
  | 'catalogue'
  | 'knowledge'
  | 'lobby'
  | 'load'
  | 'replays'
  | 'settings'
  | 'credits';

/** A screen and its teardown, which the shell runs when the screen leaves, for handlers bound outside
 *  its element. */
export interface MountedScreen {
  readonly element: HTMLElement;
  readonly dispose?: () => void;
  /** Takes an Esc the screen has a use for; false lets it lead back. */
  readonly escape?: () => boolean;
}

export type MainNavItem =
  | {
      readonly id: Extract<
        MenuScreen,
        'newGame' | 'load' | 'replays' | 'multiplayer' | 'catalogue' | 'knowledge' | 'settings' | 'credits'
      >;
      readonly kind: 'open';
    }
  /** Leaves the menu for the entry `entry` names. */
  | { readonly id: 'editor'; readonly kind: 'launch'; readonly entry: string }
  | { readonly id: 'fullscreen'; readonly kind: 'fullscreen' }
  | { readonly id: 'exit'; readonly kind: 'exit' };

/** The main screen's entries in display order: the games, the rest there is to do, and the program's own. */
export interface MainNav {
  readonly play: readonly MainNavItem[];
  readonly more: readonly MainNavItem[];
  readonly foot: readonly MainNavItem[];
}

export interface MenuDevice {
  readonly browser: boolean;
  readonly touchOnly: boolean;
  /** The page may ask for fullscreen, which only a browser's page has to. */
  readonly fullscreenControllable: boolean;
}

/** A page cannot close the browser tab that opened it, so only the desktop shell offers an exit. The
 *  editor needs a mouse and a keyboard, so a touch-only device is not offered it. */
export function mainNavFor(device: MenuDevice): MainNav {
  const editor: MainNavItem = { id: 'editor', kind: 'launch', entry: editorEntry() };
  return {
    play: [
      { id: 'newGame', kind: 'open' },
      { id: 'multiplayer', kind: 'open' },
      { id: 'load', kind: 'open' },
    ],
    more: [
      { id: 'catalogue', kind: 'open' },
      ...(device.touchOnly ? [] : [editor]),
      { id: 'replays', kind: 'open' },
      { id: 'knowledge', kind: 'open' },
    ],
    foot: [
      { id: 'settings', kind: 'open' },
      { id: 'credits', kind: 'open' },
      ...(device.fullscreenControllable ? [{ id: 'fullscreen', kind: 'fullscreen' } as const] : []),
      ...(device.browser ? [] : [{ id: 'exit', kind: 'exit' } as const]),
    ],
  };
}

/** Where Esc and the back link lead; `null` on the main screen. */
export function backTarget(screen: MenuScreen): MenuScreen | null {
  if (screen === 'main') return null;
  if (screen === 'lobby') return 'newGame';
  return 'main';
}

/** The `?menu=` of the ranking, a tab of the multiplayer screen. */
export const RANKING_LINK = 'ranking';

/** The first screen a `?menu=` deep link asks for: `campaign` is New Game on its Campaign tab, where
 *  a finished campaign mission returns. */
export function deepLinkScreen(menu: string | null): {
  readonly screen: MenuScreen;
  readonly content: MapContentTab | null;
} {
  if (menu === 'campaign') return { screen: 'newGame', content: 'campaign' };
  if (menu === 'multiplayer' || menu === RANKING_LINK) return { screen: 'multiplayer', content: null };
  if (menu === 'knowledge') return { screen: 'knowledge', content: null };
  return { screen: 'main', content: null };
}
