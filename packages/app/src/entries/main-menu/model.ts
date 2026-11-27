import { GAME_VERSION } from '../../build-version.js';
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

export const VERSION_LINE = `alpha ${GAME_VERSION} · AGPL-3.0`;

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
  | { readonly id: 'exit'; readonly kind: 'exit' };

/** The entry that opens the editor, on map `mapId` where one is given. */
export const editorEntry = (mapId?: string): string =>
  mapId === undefined ? '?editor' : `?editor=${encodeURIComponent(mapId)}`;

/** Main-screen nav in display order. */
export const MAIN_NAV: readonly MainNavItem[] = [
  { id: 'newGame', kind: 'open' },
  { id: 'load', kind: 'open' },
  { id: 'replays', kind: 'open' },
  { id: 'multiplayer', kind: 'open' },
  { id: 'catalogue', kind: 'open' },
  { id: 'editor', kind: 'launch', entry: editorEntry() },
  { id: 'knowledge', kind: 'open' },
  { id: 'settings', kind: 'open' },
  { id: 'credits', kind: 'open' },
  { id: 'exit', kind: 'exit' },
];

/** A page cannot close the browser tab that opened it, so only the desktop shell offers an exit. The
 *  editor needs a mouse and a keyboard, so a touch-only device is not offered it. */
export function mainNavFor(browser: boolean, touchOnly: boolean): readonly MainNavItem[] {
  return MAIN_NAV.filter(
    (item) => !(browser && item.kind === 'exit') && !(touchOnly && item.id === 'editor'),
  );
}

/** Where Esc and the back link lead; `null` on the main screen. */
export function backTarget(screen: MenuScreen): MenuScreen | null {
  if (screen === 'main') return null;
  if (screen === 'lobby') return 'newGame';
  return 'main';
}

/** Moves focus by `delta` (+1 down, -1 up) over the rows, wrapping at the ends. */
export function moveFocus(items: readonly unknown[], from: number, delta: 1 | -1): number {
  if (items.length === 0) return from;
  return (((from + delta) % items.length) + items.length) % items.length;
}

/** The first screen a `?menu=` deep link asks for: `campaign` is New Game on its Campaign tab, where
 *  a finished campaign mission returns. */
export function deepLinkScreen(menu: string | null): {
  readonly screen: MenuScreen;
  readonly content: MapContentTab | null;
} {
  if (menu === 'campaign') return { screen: 'newGame', content: 'campaign' };
  if (menu === 'multiplayer') return { screen: 'multiplayer', content: null };
  if (menu === 'knowledge') return { screen: 'knowledge', content: null };
  return { screen: 'main', content: null };
}
