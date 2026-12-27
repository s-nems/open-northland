import { messages } from '@open-northland/i18n';
import { backTarget, type MenuScreen } from './model.js';

/** The back+title header a sub-screen opens with; screens append their own tools after. `target` names
 *  where the back button leads when the screen opens from more than one place. */
export function screenHead(
  screen: Exclude<MenuScreen, 'main' | 'lobby'>,
  open: (screen: MenuScreen) => void,
  target: MenuScreen = backTarget(screen) ?? 'main',
): HTMLDivElement {
  return namedHead(messages().mainMenu.screenTitles[screen], open, target);
}

/** The same header under a `name` of what the screen is about, such as the lobby's map. */
export function namedHead(
  name: string,
  open: (screen: MenuScreen) => void,
  target: MenuScreen,
): HTMLDivElement {
  const { backLabels } = messages().mainMenu;
  const head = document.createElement('div');
  head.className = 'main-menu__screen-head';
  const back = document.createElement('button');
  back.type = 'button';
  back.className = 'main-menu__back';
  back.textContent = `← ${target === 'newGame' ? backLabels.newGame : backLabels.main}`;
  back.addEventListener('click', () => open(target));
  const title = document.createElement('h1');
  title.className = 'main-menu__screen-title';
  title.textContent = name;
  head.append(back, title);
  return head;
}
