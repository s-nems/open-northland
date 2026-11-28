import { messages } from '../../../i18n/index.js';
import type { MapSelectItem } from '../map-select/model.js';
import { selectControl, showChoiceDetail } from './select.js';

/** The lobby's settings row class, which the dropdown shares with the other settings. */
const OPTION_ROW_CLASS = 'main-menu__lobby-option-row';

/**
 * The dropdown that picks the mode of `base` a room plays; `change` gets null for the base map itself.
 * It lists the base first, by the name of its own rules or as the original, then the modes by name.
 * Each choice's detail is its tooltip. Empty for a map without modes.
 */
export function mapModeControls(
  base: MapSelectItem,
  current: MapSelectItem | null,
  change: (mode: MapSelectItem | null) => void,
): HTMLElement[] {
  if (base.modes.length === 0) return [];
  const lobby = messages().mainMenu.lobby;
  const choices = [base, ...base.modes];
  const label = (choice: MapSelectItem) =>
    choice.mode?.name ?? (choice === base ? lobby.mapModeOriginal : choice.title);
  const held = (id: string) => choices.find((choice) => choice.id === id);
  const control = selectControl(
    lobby.mapModeLabel,
    choices.map((choice) => ({ id: choice.id, label: label(choice) })),
    (id) => {
      const picked = held(id);
      if (picked === undefined) return;
      paint(picked);
      change(picked === base ? null : picked);
    },
    OPTION_ROW_CLASS,
  );
  function paint(choice: MapSelectItem): void {
    control.update(choice.id, false);
    showChoiceDetail(control.root, choice.mode?.detail);
  }
  paint(current === null ? base : (held(current.id) ?? base));
  return [control.root];
}
