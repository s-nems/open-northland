import { formatMessage } from '../../../i18n/index.js';
import {
  type PresetRules,
  presetName,
  RULE_PRESET_NAME_LENGTH,
  type RulePreset,
  type RulePresets,
} from '../../../view/settings/rule-presets.js';
import { node } from '../dom.js';
import { menuSettings, updateSettings } from '../settings/state.js';
import { OWN_ESCAPE_ATTRIBUTE } from './advanced.js';

export interface PresetText {
  /** The bar's name. */
  readonly title: string;
  /** The standard game's preset. */
  readonly standard: string;
  /** A slot's name until the player gives it one, with `{n}`. */
  readonly slot: string;
  /** An empty slot's button. */
  readonly empty: string;
  /** An empty slot's description, with `{name}`. */
  readonly emptyTip: string;
  /** The button that saves over a kept preset or renames it, with `{name}`. */
  readonly edit: string;
  readonly editTip: string;
  readonly nameLabel: string;
  readonly save: string;
  readonly cancel: string;
  /** Says what saving does. */
  readonly saveHint: string;
}

/** The store's presets, read and written through the menu's settings session. */
export const presetStore = {
  read: (): RulePresets => menuSettings().rulePresets,
  write: (presets: RulePresets): void => void updateSettings({ rulePresets: presets }),
};

const SVG_NS = 'http://www.w3.org/2000/svg';

/** A pencil, the edit button's mark. */
function pencil(): SVGSVGElement {
  const icon = document.createElementNS(SVG_NS, 'svg');
  icon.setAttribute('viewBox', '0 0 16 16');
  icon.setAttribute('aria-hidden', 'true');
  const path = document.createElementNS(SVG_NS, 'path');
  path.setAttribute('d', 'M10.5 2.5l3 3L6 13H3v-3z M9 4l3 3');
  icon.append(path);
  return icon;
}

/** The marker of a slot whose rules the window shows: the standard game, or a slot's index. */
type Matched = 'standard' | number | null;

/**
 * The presets bar of the advanced window: the standard game and the player's slots. A kept preset
 * applies on a press; an empty slot, or a kept one's edit button, opens a name field that saves the
 * window's current rules there. The preset whose rules the window shows is marked pressed.
 */
export function presetBar(options: {
  readonly text: PresetText;
  readonly store: typeof presetStore;
  /** The window's rules as a preset holds them. */
  readonly current: () => PresetRules;
  /** Whether the window shows `rules`, as this screen plays them. */
  readonly shows: (rules: PresetRules) => boolean;
  readonly applyStandard: () => void;
  readonly apply: (rules: PresetRules) => void;
  /** The store took a preset; what the window shows may now be it. */
  readonly saved: () => void;
}) {
  const { text, store } = options;
  const root = node('div', 'main-menu__presets');
  root.setAttribute('role', 'group');
  root.setAttribute('aria-label', text.title);
  const list = node('div', 'main-menu__presets-list');
  root.append(node('span', 'main-menu__presets-title', text.title), list);

  const editor = node('form', 'main-menu__preset-editor');
  editor.setAttribute(OWN_ESCAPE_ATTRIBUTE, '');
  editor.hidden = true;
  const field = node('input', 'main-menu__preset-name');
  field.type = 'text';
  field.maxLength = RULE_PRESET_NAME_LENGTH;
  field.setAttribute('aria-label', text.nameLabel);
  const hint = node('span', 'main-menu__preset-hint', text.saveHint);
  const save = node('button', 'main-menu__ghost is-accent', text.save);
  save.type = 'submit';
  const cancel = node('button', 'main-menu__ghost', text.cancel);
  cancel.type = 'button';
  editor.append(field, save, cancel, hint);
  root.append(editor);

  let presets = store.read();
  let editing: number | null = null;
  let matched: Matched = null;

  const nameOf = (slot: number, preset: RulePreset | null): string =>
    preset !== null && preset.name !== '' ? preset.name : formatMessage(text.slot, { n: slot + 1 });

  function chip(label: string, pressed: boolean): HTMLButtonElement {
    const button = node('button', 'main-menu__preset', label);
    button.type = 'button';
    button.setAttribute('aria-pressed', String(pressed));
    button.classList.toggle('is-active', pressed);
    return button;
  }

  function paint(): void {
    const standard = chip(text.standard, matched === 'standard');
    standard.dataset.preset = 'standard';
    standard.addEventListener('click', options.applyStandard);
    const slots = presets.slots.map((preset, slot) => {
      const name = nameOf(slot, preset);
      if (preset === null) {
        const empty = chip(text.empty, false);
        empty.classList.add('is-empty', 'main-menu__tip-host');
        empty.dataset.tip = formatMessage(text.emptyTip, { name });
        empty.dataset.preset = String(slot);
        empty.setAttribute('aria-label', formatMessage(text.emptyTip, { name }));
        empty.addEventListener('click', () => edit(slot));
        return empty;
      }
      const group = node('div', 'main-menu__preset-slot');
      const apply = chip(name, matched === slot);
      apply.dataset.preset = String(slot);
      apply.addEventListener('click', () => options.apply(preset.rules));
      const change = node('button', 'main-menu__preset-edit main-menu__tip-host');
      change.type = 'button';
      change.dataset.tip = text.editTip;
      change.dataset.presetEdit = String(slot);
      change.setAttribute('aria-label', formatMessage(text.edit, { name }));
      change.append(pencil());
      change.addEventListener('click', () => edit(slot));
      group.append(apply, change);
      return group;
    });
    list.replaceChildren(standard, ...slots);
  }

  function edit(slot: number): void {
    editing = slot;
    const name = nameOf(slot, presets.slots[slot] ?? null);
    field.value = name;
    list.hidden = true;
    editor.hidden = false;
    field.focus();
    field.select();
  }

  function endEdit(): void {
    const slot = editing;
    editing = null;
    editor.hidden = true;
    list.hidden = false;
    if (slot !== null) list.querySelector<HTMLElement>(`[data-preset="${slot}"]`)?.focus();
  }

  editor.addEventListener('submit', (event) => {
    event.preventDefault();
    const slot = editing;
    if (slot === null) return;
    const kept: RulePreset = { name: presetName(field.value), rules: options.current() };
    presets = { ...presets, slots: presets.slots.map((preset, at) => (at === slot ? kept : preset)) };
    store.write(presets);
    endEdit();
    options.saved();
  });
  cancel.addEventListener('click', endEdit);
  field.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape') return;
    event.preventDefault();
    endEdit();
  });

  /** What the bar shows, so an update that changes none of it leaves the buttons, and the focus and
   *  hover on them, alone. */
  let painted = '';
  return {
    root,
    /** Marks the preset the window shows and returns its name when it is one of the player's;
     *  `standard` says the window shows the standard game. A viewer who cannot change the rules sees
     *  no bar. */
    update(standard: boolean, readonly: boolean): string | null {
      if (readonly && editing !== null) endEdit();
      root.hidden = readonly;
      presets = store.read();
      const slot = presets.slots.findIndex((preset) => preset !== null && options.shows(preset.rules));
      matched = standard ? 'standard' : slot === -1 ? null : slot;
      const shown = [
        String(matched),
        ...presets.slots.map((preset, at) => (preset === null ? '' : nameOf(at, preset))),
      ];
      if (shown.join('\n') !== painted) {
        painted = shown.join('\n');
        const focused = document.activeElement instanceof HTMLElement ? document.activeElement : null;
        const again = focused?.dataset.preset ?? null;
        paint();
        if (again !== null) list.querySelector<HTMLElement>(`[data-preset="${again}"]`)?.focus();
      }
      return typeof matched === 'number' ? nameOf(matched, presets.slots[matched] ?? null) : null;
    },
  };
}
