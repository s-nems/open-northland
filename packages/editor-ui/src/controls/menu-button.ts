import { messages } from '@open-northland/i18n';
import { button, write } from '@open-northland/ui/parts/dom';

/** „Wróć do menu”, the game's own words for leaving to its main menu. */
export function menuButton(onLeave: () => void): HTMLButtonElement {
  const leave = button('on-button editor-leave');
  write(leave, messages().hud.returnToMenu);
  leave.addEventListener('click', onLeave);
  return leave;
}
