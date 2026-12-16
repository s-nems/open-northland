import type { MapSelectItem } from '@open-northland/content/map-source/listing';
import { messages } from '@open-northland/i18n';
import { node } from '../dom.js';
import { selectControl, showChoiceDetail } from './select.js';

/**
 * The panel that picks the mode of `base` a room plays, set apart from the other settings as the one
 * that decides what the match is; `change` gets null for the base map itself. Its dropdown lists the
 * base first, by the name of its own rules or as the original, then the modes by name; the chosen
 * one's description is the panel's hover tip. Null for a map without modes.
 */
export function mapModePanel(
  base: MapSelectItem,
  current: MapSelectItem | null,
  change: (mode: MapSelectItem | null) => void,
): HTMLElement | null {
  if (base.modes.length === 0) return null;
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
    'main-menu__mode-panel-row',
  );
  control.caption.className = 'main-menu__mode-panel-title';
  const panel = node('section', 'main-menu__mode-panel');
  panel.append(control.root);
  function paint(choice: MapSelectItem): void {
    control.update(choice.id, false);
    showChoiceDetail(panel, choice.mode?.detail);
  }
  paint(current === null ? base : (held(current.id) ?? base));
  return panel;
}
