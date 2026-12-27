import { BRAND_LOGO_STACKED, BRAND_LOGO_STACKED_SIZE } from '@open-northland/client-shell/boot/brand-art';
import {
  enterFullscreen,
  fullscreenControllable,
  fullscreenOptedOut,
  isFullscreen,
  onFullscreenChange,
} from '@open-northland/client-shell/page/fullscreen';
import { targetSearch } from '@open-northland/client-shell/target-search';
import { formatMessage, formatNumber, messages } from '@open-northland/i18n';
import { servedByBrowser } from '@open-northland/platform/host';
import { GLYPH } from '@open-northland/ui/icons';
import type { LaunchEntry } from '../../../launch.js';
import { touchOnlyDevice } from '../../../view/platform/device-notice.js';
import { node } from '../dom.js';
import { type MainNavItem, type MenuScreen, type MountedScreen, mainNavFor } from '../model.js';
import type { MenuNews } from '../news/model.js';
import { mountNewsPanel } from '../news/panel.js';
import { leadCard } from './lead-card.js';
import { watchOnlinePlayers } from './online.js';

/** The marks beside the smaller entries; the games stand without one. */
const NAV_GLYPHS: Partial<Record<MainNavItem['id'], string>> = {
  catalogue: GLYPH.map,
  editor: GLYPH.pen,
  replays: GLYPH.replay,
  knowledge: GLYPH.book,
  settings: GLYPH.gear,
  credits: GLYPH.info,
  fullscreen: GLYPH.enlarge,
  exit: GLYPH.exit,
};

export interface HomeScreenOptions {
  readonly open: (screen: MenuScreen) => void;
  readonly launch: LaunchEntry;
  readonly news: Promise<MenuNews>;
  readonly params: URLSearchParams;
}

/** The menu's main screen: one column over the settlement, the news in the opposite corner. */
export function homeScreen({ open, launch, news, params }: HomeScreenOptions): MountedScreen {
  const scope = new AbortController();
  const { signal } = scope;
  const copy = messages().mainMenu;
  const screen = node('div', 'main-menu__main');
  const column = node('div', 'main-menu__column');

  const logo = node('h1', 'main-menu__logo');
  const logoArt = node('img');
  logoArt.src = BRAND_LOGO_STACKED;
  logoArt.alt = 'Open Northland';
  logoArt.width = BRAND_LOGO_STACKED_SIZE.width;
  logoArt.height = BRAND_LOGO_STACKED_SIZE.height;
  logoArt.decoding = 'async';
  logo.append(logoArt);

  const navButton = (item: MainNavItem): HTMLButtonElement => {
    const button = node('button', 'main-menu__nav-item');
    button.type = 'button';
    button.dataset.navId = item.id;
    button.innerHTML = NAV_GLYPHS[item.id] ?? '';
    button.append(node('span', '', copy.items[item.id]));
    switch (item.kind) {
      case 'exit':
        // Quits without confirmation.
        button.addEventListener('click', () => window.close());
        break;
      case 'launch':
        button.addEventListener('click', () => launch(targetSearch(item.entry)));
        break;
      case 'fullscreen': {
        const paint = (): void => {
          button.hidden = isFullscreen();
        };
        button.addEventListener('click', () => void enterFullscreen());
        onFullscreenChange(paint, signal);
        paint();
        break;
      }
      case 'open':
        button.addEventListener('click', () => open(item.id));
    }
    if (item.id === 'multiplayer') {
      const online = node('span', 'main-menu__online');
      online.hidden = true;
      button.append(online);
      watchOnlinePlayers((players) => {
        online.hidden = players === null;
        if (players !== null)
          online.textContent = formatMessage(copy.online, { count: formatNumber(players) });
      }, signal);
    }
    return button;
  };

  const nav = node('nav', 'main-menu__nav');
  const items = mainNavFor({
    browser: servedByBrowser(),
    touchOnly: touchOnlyDevice(),
    fullscreenControllable: fullscreenControllable() && !fullscreenOptedOut(params),
  });
  for (const part of ['play', 'more', 'foot'] as const) {
    const group = node('div', `main-menu__nav-${part}`);
    group.append(...items[part].map(navButton));
    nav.append(group);
  }

  column.append(logo, leadCard(launch, signal), nav);
  screen.append(column);
  mountNewsPanel(screen, news, signal);
  return { element: screen, dispose: () => scope.abort() };
}
