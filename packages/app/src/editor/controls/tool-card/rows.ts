import { element, setHidden, write } from '../../../hud/dom/parts/dom.js';
import { createSwitch, type Switch } from '../../../hud/dom/parts/switch.js';
import { KEY_ATTRIBUTE } from '../control-key.js';

/** A named control on one line: its caption in the caption column, the control in the control column. */
export function controlRow(label: string, control: HTMLElement): HTMLElement {
  const line = element('div', 'editor-row');
  const caption = element('span', 'editor-row__caption');
  write(caption, label);
  line.append(caption, control);
  return line;
}

/** A switch on its line, with what it says beside its caption. */
export interface SwitchRow {
  readonly row: HTMLElement;
  readonly control: Switch;
  /** Say `text` after the caption, quieter than it: how far the switch reaches as things stand, or why it
   *  is off; nothing with null. */
  hint(text: string | null): void;
}

/** A switch with its caption after it, as every stage lays one; `key` finds it again. */
export function switchRow(label: string, tip: string, key: string, toggle: (on: boolean) => void): SwitchRow {
  const row = element('label', 'editor-switch-row');
  const caption = element('span', 'editor-switch-row__caption');
  write(caption, label);
  const hint = element('span', 'editor-switch-row__hint');
  hint.hidden = true;
  const control = createSwitch(label, tip, toggle);
  control.element.setAttribute(KEY_ATTRIBUTE, key);
  row.append(control.element, caption, hint);
  return {
    row,
    control,
    hint(text) {
      write(hint, text ?? '');
      setHidden(hint, text === null);
    },
  };
}
