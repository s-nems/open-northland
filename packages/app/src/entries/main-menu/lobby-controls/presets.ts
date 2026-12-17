import {
  type PresetRules,
  presetName,
  RULE_PRESET_NAME_LENGTH,
  type RulePreset,
  type RulePresets,
} from '@open-northland/client-shell/match-rules/presets';
import { formatMessage } from '@open-northland/i18n';
import { node } from '../dom.js';
import { menuSettings, updateSettings } from '../settings/state.js';
import { OWN_ESCAPE_ATTRIBUTE } from './advanced.js';
import { presetIcon } from './preset-icons.js';
import { rulesShare, type ShareText } from './rules-share.js';

export interface PresetText extends ShareText {
  /** The bar's name. */
  readonly title: string;
  /** The default game's preset, the standard game. */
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
  /** Empties a kept preset's slot. */
  readonly remove: string;
  /** Says what saving does. */
  readonly saveHint: string;
}

/** The store's presets, read and written through the menu's settings session. */
export const presetStore = {
  read: (): RulePresets => menuSettings().rulePresets,
  write: (presets: RulePresets): void => void updateSettings({ rulePresets: presets }),
};

/** The marker of a slot whose rules the window shows: the standard game, or a slot's index. */
type Matched = 'standard' | number | null;

/**
 * The presets bar of the advanced window: the standard game and the player's slots. A kept preset
 * applies on a press; an empty slot, or a kept one's edit button, opens a name field that saves the
 * window's current rules there or empties the slot. The preset whose rules the window shows is marked
 * pressed. Copy and paste at the bar's end carry the rules as a text (`rules-share.ts`).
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
  const title = node('span', 'main-menu__presets-title', text.title);
  const list = node('div', 'main-menu__presets-list');
  root.append(title, list);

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
  const remove = node('button', 'main-menu__ghost', text.remove);
  remove.type = 'button';
  const cancel = node('button', 'main-menu__ghost', text.cancel);
  cancel.type = 'button';
  editor.append(field, save, remove, cancel, hint);
  // Escape anywhere in the editor closes it and goes no further: the screen behind would take it as a
  // step back.
  editor.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape') return;
    event.preventDefault();
    event.stopPropagation();
    endEdit();
  });

  const share = rulesShare({
    text,
    current: options.current,
    apply: options.apply,
    opening: () => {
      if (editing !== null) endEdit();
    },
    laid: () => lay(),
  });
  root.append(editor, share.form, share.buttons, share.message);

  let presets = store.read();
  let editing: number | null = null;
  let readonly = false;
  let matched: Matched = null;

  /** Shows the part of the bar the open field and the viewer's rights leave: an open field stands
   *  in the bar's place, and a viewer who cannot change the rules keeps only Copy. */
  function lay(): void {
    title.hidden = readonly;
    list.hidden = readonly || editing !== null || share.isOpen();
    editor.hidden = editing === null;
    share.lay(editing !== null);
  }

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
      change.append(presetIcon('pencil'));
      change.addEventListener('click', () => edit(slot));
      group.append(apply, change);
      return group;
    });
    list.replaceChildren(standard, ...slots);
  }

  function edit(slot: number): void {
    share.close();
    editing = slot;
    const preset = presets.slots[slot] ?? null;
    field.value = nameOf(slot, preset);
    remove.hidden = preset === null;
    lay();
    field.focus();
    field.select();
  }

  function endEdit(): void {
    const slot = editing;
    editing = null;
    lay();
    if (slot !== null) list.querySelector<HTMLElement>(`[data-preset="${slot}"]`)?.focus();
  }

  /** Keeps `preset` in the editor's slot, null emptying it, and closes the editor. */
  function keep(preset: RulePreset | null): void {
    const slot = editing;
    if (slot === null) return;
    presets = { ...presets, slots: presets.slots.map((kept, at) => (at === slot ? preset : kept)) };
    store.write(presets);
    // The focus stays on the slot's button: the update below paints the slot again and puts it back.
    endEdit();
    options.saved();
  }

  editor.addEventListener('submit', (event) => {
    event.preventDefault();
    keep({ name: presetName(field.value), rules: options.current() });
  });
  remove.addEventListener('click', () => keep(null));
  cancel.addEventListener('click', endEdit);

  /** What the bar shows, so an update that changes none of it leaves the buttons, and the focus and
   *  hover on them, alone. */
  let painted = '';
  return {
    root,
    /** Marks the preset the window shows and returns its name when it is one of the player's;
     *  `standard` says the window shows the standard game. A viewer who cannot change the rules keeps
     *  Copy alone. */
    update(standard: boolean, frozen: boolean): string | null {
      if (frozen && editing !== null) endEdit();
      share.setReadonly(frozen);
      readonly = frozen;
      lay();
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
    /** Lets the window go: nothing the bar still waits on changes it afterwards. */
    dispose: share.dispose,
  };
}
