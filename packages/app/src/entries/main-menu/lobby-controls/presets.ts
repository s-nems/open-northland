import { formatMessage } from '../../../i18n/index.js';
import {
  type PresetRules,
  presetName,
  RULE_PRESET_NAME_LENGTH,
  type RulePreset,
  type RulePresets,
} from '../../../view/settings/rule-presets.js';
import {
  decodeSharedRules,
  encodeSharedRules,
  type SharedRulesRefusal,
} from '../../../view/settings/rule-share.js';
import { node } from '../dom.js';
import { menuSettings, updateSettings } from '../settings/state.js';
import { OWN_ESCAPE_ATTRIBUTE } from './advanced.js';

export interface PresetText {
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
  readonly cancel: string;
  /** Says what saving does. */
  readonly saveHint: string;
  /** The button that copies the window's rules as a text to send. */
  readonly copy: string;
  readonly copyTip: string;
  /** The button that applies rules from a copied text. */
  readonly paste: string;
  readonly pasteTip: string;
  /** The rules text's field, for a clipboard the page cannot reach. */
  readonly textLabel: string;
  /** Asks to copy the selected text by hand. */
  readonly copyByHand: string;
  /** Asks to paste the text into the field; also the empty field's placeholder. */
  readonly pasteByHand: string;
  /** Applies the text pasted into the field. */
  readonly apply: string;
  /** Closes the copy field. */
  readonly close: string;
  readonly copied: string;
  readonly pasted: string;
  /** Why a pasted text changed nothing, by its refusal. */
  readonly refused: Readonly<Record<SharedRulesRefusal, string>>;
}

/** The store's presets, read and written through the menu's settings session. */
export const presetStore = {
  read: (): RulePresets => menuSettings().rulePresets,
  write: (presets: RulePresets): void => void updateSettings({ rulePresets: presets }),
};

const SVG_NS = 'http://www.w3.org/2000/svg';

/** A line icon on the bar's 16-unit grid, drawn with the bar's stroke. */
function lineIcon(d: string): SVGSVGElement {
  const icon = document.createElementNS(SVG_NS, 'svg');
  icon.setAttribute('viewBox', '0 0 16 16');
  icon.setAttribute('aria-hidden', 'true');
  const path = document.createElementNS(SVG_NS, 'path');
  path.setAttribute('d', d);
  icon.append(path);
  return icon;
}

/** The bar's icons: the edit button's pencil, two sheets for Copy, a clipboard taking a sheet in for
 *  Paste, and the check a done copy or paste shows for a moment. */
const ICON_PATHS = {
  pencil: 'M10.5 2.5l3 3L6 13H3v-3z M9 4l3 3',
  copy: 'M3 5.5h7v8H3z M6 5.5V2.5h7v8h-3',
  paste: 'M5.5 3H3.5v10.5h9V3h-2 M5.5 1.75h5v2.5h-5z M8 6.5v5 M6 9.5l2 2 2-2',
  done: 'M3 8.5l3.25 3.25L13 5',
} as const;
type IconName = keyof typeof ICON_PATHS;
const icon = (name: IconName): SVGSVGElement => lineIcon(ICON_PATHS[name]);

/** The marker of a slot whose rules the window shows: the standard game, or a slot's index. */
type Matched = 'standard' | number | null;

/** The bar's two ways of carrying the rules as a text. */
type ShareAction = 'copy' | 'paste';

/** What the rules text's field is open for: a clipboard the page could not reach. */
type TextField = ShareAction;

/** How long a refused paste's message stays. */
const REFUSAL_SHOWN_MS = 10000;

/** How long a done copy or paste shows its check on the button. */
const DONE_SHOWN_MS = 1600;

/** The clipboard, where the page may reach it. */
const clipboardOf = (): Clipboard | undefined => navigator.clipboard as Clipboard | undefined;

/**
 * The presets bar of the advanced window: the standard game and the player's slots. A kept preset
 * applies on a press; an empty slot, or a kept one's edit button, opens a name field that saves the
 * window's current rules there or empties the slot. The preset whose rules the window shows is marked
 * pressed. Copy and paste carry the rules as a text (`view/settings/rule-share.ts`), through a field where the
 * clipboard cannot be reached; a pasted text applies as a preset does.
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

  const textForm = node('form', 'main-menu__preset-editor');
  textForm.setAttribute(OWN_ESCAPE_ATTRIBUTE, '');
  textForm.hidden = true;
  const textField = node('input', 'main-menu__preset-name main-menu__rules-text');
  textField.type = 'text';
  textField.spellcheck = false;
  textField.autocomplete = 'off';
  textField.setAttribute('aria-label', text.textLabel);
  const applyText = node('button', 'main-menu__ghost is-accent', text.apply);
  applyText.type = 'submit';
  const textDone = node('button', 'main-menu__ghost');
  textDone.type = 'button';
  const textHint = node('span', 'main-menu__preset-hint');
  textForm.append(textField, applyText, textDone, textHint);

  /** An icon button at the bar's end; the tip names it with what it does. */
  const shareButton = (name: ShareAction, label: string, tip: string): HTMLButtonElement => {
    const button = node('button', 'main-menu__preset-share main-menu__tip-host');
    button.type = 'button';
    button.dataset.tip = tip;
    button.setAttribute('aria-label', label);
    button.append(icon(name));
    return button;
  };
  const tips: Readonly<Record<ShareAction, string>> = { copy: text.copyTip, paste: text.pasteTip };
  const copy = shareButton('copy', text.copy, tips.copy);
  const paste = shareButton('paste', text.paste, tips.paste);
  const shareButtons: Readonly<Record<ShareAction, HTMLButtonElement>> = { copy, paste };
  const share = node('div', 'main-menu__presets-share');
  share.append(copy, paste);
  // A refusal shows as a bubble; a done copy or paste only speaks to a screen reader, the button's
  // check showing it.
  const message = node('p', 'main-menu__presets-message');
  message.setAttribute('role', 'status');
  message.hidden = true;
  root.append(editor, textForm, share, message);

  let presets = store.read();
  let editing: number | null = null;
  let textOpen: TextField | null = null;
  let readonly = false;
  let matched: Matched = null;
  let messageTimer: ReturnType<typeof setTimeout> | undefined;
  const doneTimers = new Map<ShareAction, ReturnType<typeof setTimeout>>();

  /** Shows the part of the bar the open field and the viewer's rights leave: an open field stands
   *  in the bar's place, and a viewer who cannot change the rules keeps only Copy. */
  function lay(): void {
    const fieldOpen = editing !== null || textOpen !== null;
    title.hidden = readonly;
    list.hidden = readonly || fieldOpen;
    editor.hidden = editing === null;
    textForm.hidden = textOpen === null;
    share.hidden = fieldOpen;
    paste.hidden = readonly;
  }

  /** Why a paste changed nothing, in a bubble under the bar's end for a while. */
  function refuse(why: string): void {
    clearTimeout(messageTimer);
    message.textContent = why;
    message.hidden = false;
    message.classList.remove('is-quiet');
    messageTimer = setTimeout(() => {
      message.hidden = true;
    }, REFUSAL_SHOWN_MS);
  }

  /** A done copy or paste: its button shows a check and the tip says what happened, for a moment. */
  function done(action: ShareAction, said: string): void {
    clearTimeout(messageTimer);
    message.textContent = said;
    message.hidden = false;
    message.classList.add('is-quiet');
    const button = shareButtons[action];
    clearTimeout(doneTimers.get(action));
    button.classList.add('is-done');
    button.dataset.tip = said;
    button.replaceChildren(icon('done'));
    doneTimers.set(
      action,
      setTimeout(() => {
        doneTimers.delete(action);
        button.classList.remove('is-done');
        button.dataset.tip = tips[action];
        button.replaceChildren(icon(action));
      }, DONE_SHOWN_MS),
    );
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
      change.append(icon('pencil'));
      change.addEventListener('click', () => edit(slot));
      group.append(apply, change);
      return group;
    });
    list.replaceChildren(standard, ...slots);
  }

  function edit(slot: number): void {
    closeText(null);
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

  /** Opens the rules text's field over the bar: the copied text selected, or an empty field to paste
   *  into. */
  function openText(open: TextField, value: string): void {
    if (editing !== null) endEdit();
    textOpen = open;
    textField.value = value;
    textField.readOnly = open === 'copy';
    textField.placeholder = open === 'paste' ? text.pasteByHand : '';
    applyText.hidden = open === 'copy';
    textDone.textContent = open === 'copy' ? text.close : text.cancel;
    textHint.textContent = open === 'copy' ? text.copyByHand : text.pasteByHand;
    message.hidden = true;
    lay();
    textField.focus();
    textField.select();
  }

  /** Closes the rules text's field, the focus back on `focus`. */
  function closeText(focus: HTMLElement | null): void {
    if (textOpen === null) return;
    textOpen = null;
    lay();
    focus?.focus();
  }

  /** Applies a shared text's rules as a preset's, or says why it changed nothing. */
  function take(shared: string): boolean {
    const read = decodeSharedRules(shared);
    if (!read.ok) {
      refuse(text.refused[read.refusal]);
      return false;
    }
    options.apply(read.rules);
    done('paste', text.pasted);
    return true;
  }

  async function copyRules(): Promise<void> {
    const shared = encodeSharedRules(options.current());
    const clipboard = clipboardOf();
    const written =
      clipboard?.writeText !== undefined &&
      (await clipboard.writeText(shared).then(
        () => true,
        () => false,
      ));
    if (written) done('copy', text.copied);
    else openText('copy', shared);
  }

  async function pasteRules(): Promise<void> {
    const clipboard = clipboardOf();
    const read =
      clipboard?.readText === undefined
        ? null
        : await clipboard.readText().then(
            (shared) => shared,
            () => null,
          );
    // The right to change the rules may have gone while the clipboard answered.
    if (readonly) return;
    if (read === null) openText('paste', '');
    else take(read);
  }

  copy.addEventListener('click', () => void copyRules());
  paste.addEventListener('click', () => void pasteRules());
  textForm.addEventListener('submit', (event) => {
    event.preventDefault();
    const open = textOpen;
    if (open === 'copy') closeText(copy);
    else if (open === 'paste' && !readonly && take(textField.value)) closeText(paste);
  });
  textDone.addEventListener('click', () => closeText(textOpen === 'copy' ? copy : paste));
  for (const [input, close] of [
    [field, endEdit],
    [textField, () => textDone.click()],
  ] as const) {
    input.addEventListener('keydown', (event) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      close();
    });
  }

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
      if (frozen && textOpen === 'paste') closeText(null);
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
  };
}
