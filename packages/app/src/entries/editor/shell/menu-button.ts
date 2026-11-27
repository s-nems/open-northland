import { button, write } from '../../../hud/dom/parts/dom.js';
import { messages } from '../../../i18n/index.js';

/** „Wróć do menu”, the game's own words for leaving to its main menu. */
export function menuButton(onLeave: () => void): HTMLButtonElement {
  const leave = button('on-button editor-leave');
  write(leave, messages().hud.returnToMenu);
  leave.addEventListener('click', onLeave);
  return leave;
}
