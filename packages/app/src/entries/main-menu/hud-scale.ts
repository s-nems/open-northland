import { displayViewOf, uiScaleFor } from '@open-northland/ui/layout/ui-scale';
import { menuSettings } from './settings/state.js';

/** The scale of a HUD plane on a menu screen: the game's own for this display and window, with the
 *  player's factor for the menu. */
export function menuHudScale(): number {
  return uiScaleFor(displayViewOf(window.innerWidth, window.innerHeight), menuSettings().menuScaleFactor);
}
