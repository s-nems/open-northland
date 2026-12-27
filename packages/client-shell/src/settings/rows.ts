import { type SegChoice, segControl, settingRow, togglePill } from './controls.js';
import type { SettingsPageStore } from './page.js';
import type { MenuSettings, SwitchSetting } from './store.js';

type SettingWriter = Pick<SettingsPageStore, 'current' | 'update'>;

type ChoiceSetting = {
  [K in keyof MenuSettings]: MenuSettings[K] extends string ? K : never;
}[keyof MenuSettings];

/** Keys each of `root`'s segments, so a rerender of the page gives the focus back. */
export function markSegment(root: HTMLElement, prefix: string): void {
  for (const [index, button] of [...root.querySelectorAll('button')].entries())
    button.dataset.settingsFocus = `${prefix}:${index}`;
}

/** Keys `control`'s slider, as {@link markSegment} keys segments. */
export function markSlider(control: HTMLElement, key: string): void {
  const input = control.querySelector('input');
  if (input !== null) input.dataset.settingsFocus = key;
}

/** The row of the setting `key`, switched on or off. */
export function switchRow(
  store: SettingWriter,
  key: SwitchSetting,
  row: { readonly label: string; readonly focus: string; readonly tip?: string },
): HTMLDivElement {
  const toggle = togglePill(store.current()[key], (on) => {
    void store.update({ [key]: on });
  });
  toggle.setAttribute('aria-label', row.label);
  toggle.dataset.settingsFocus = row.focus;
  return settingRow(row.label, toggle, row.tip === undefined ? undefined : { tip: row.tip });
}

/** The setting `key` as a segment for each of its `choices`. */
export function choiceSegments<K extends ChoiceSetting>(
  store: SettingWriter,
  key: K,
  choices: readonly SegChoice<MenuSettings[K]>[],
  focus: string,
): HTMLDivElement {
  const segments = segControl(choices, store.current()[key], (choice) => {
    void store.update({ [key]: choice });
    segments.setActive(choice);
  });
  markSegment(segments.root, focus);
  return segments.root;
}
