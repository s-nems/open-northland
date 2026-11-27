import { messages } from '../../../i18n/index.js';
import type { MapSelectItem } from '../map-select/model.js';
import { selectControl, showChoiceDetail } from './select.js';
import { switchRow } from './switch-row.js';

/** The lobby's settings row class, which the switch and the dropdown share. */
const OPTION_ROW_CLASS = 'main-menu__lobby-option-row';

/**
 * What picks the mode of `base` a room plays; `change` gets null for the base map itself. A single
 * mode of a base that names no rules of its own is an on/off switch, off playing the base. A base that
 * names its own rules, or offers several modes, gets a dropdown that lists the base first and the
 * modes by name. Each choice's detail is its tooltip. Empty for a map without modes.
 */
export function mapModeControls(
  base: MapSelectItem,
  current: MapSelectItem | null,
  change: (mode: MapSelectItem | null) => void,
): HTMLElement[] {
  const [only, ...more] = base.modes;
  if (only === undefined) return [];
  if (more.length === 0 && base.mode === undefined) return [modeSwitch(only, current, change)];
  return [modeDropdown(base, current, change)];
}

function modeSwitch(
  mode: MapSelectItem,
  current: MapSelectItem | null,
  change: (mode: MapSelectItem | null) => void,
): HTMLElement {
  let on = current?.id === mode.id;
  const toggle = switchRow(mode.mode?.name ?? mode.title, () => {
    on = !on;
    toggle.paint(on, false);
    change(on ? mode : null);
  });
  const detail = mode.mode?.detail;
  if (detail !== undefined) toggle.row.title = detail;
  toggle.paint(on, false);
  return toggle.row;
}

function modeDropdown(
  base: MapSelectItem,
  current: MapSelectItem | null,
  change: (mode: MapSelectItem | null) => void,
): HTMLElement {
  const choices = [base, ...base.modes];
  const held = (id: string) => choices.find((choice) => choice.id === id);
  const control = selectControl(
    messages().mainMenu.lobby.mapModeLabel,
    choices.map((choice) => ({ id: choice.id, label: choice.mode?.name ?? choice.title })),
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
  return control.root;
}
