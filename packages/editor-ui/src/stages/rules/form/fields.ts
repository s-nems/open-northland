import type { Bounds } from '@open-northland/editor/rules';
import { formatMessage } from '@open-northland/i18n';
import { GLYPH } from '@open-northland/ui/icons';
import {
  button,
  element,
  setAttribute,
  setHidden,
  setTip,
  setValue,
  write,
} from '@open-northland/ui/parts/dom';
import { type DropdownChoice, dropdownControl } from '@open-northland/ui/parts/dropdown';
import { createSwitch } from '@open-northland/ui/parts/switch';
import { quietTextField } from '@open-northland/ui/parts/text-field';
import { KEY_ATTRIBUTE } from '../../../controls/control-key.js';
import type { Note } from '../../../controls/note.js';
import { shownValue, typedNumber } from '../../../rule-lines/inputs.js';
import './form.css';

/**
 * A control of a form of the Rules stage: it shows a value of the map, and writes the author's change
 * as one edit. Typed values commit on Enter or when the focus leaves them, the first Esc puts back what the
 * map holds and the next one leaves the field for the form, and a value outside its bounds takes the
 * nearest bound and says so.
 */
export interface Control<Value> {
  readonly element: HTMLElement;
  /** Show what `value`, the part of the map the form edits, holds, and whether the author may change it
   *  now. */
  show(value: Value, enabled: boolean): void;
}

/** The attribute of the form that takes the focus when Esc leaves one of its fields. */
export const HOME_ATTRIBUTE = 'data-esc-home';
/** A label over a control, the unit after it and its note under it. */
export function field(
  label: string,
  control: HTMLElement,
  unit: string | null,
  note: Note,
): { readonly element: HTMLElement; readonly label: HTMLElement } {
  const root = element('div', 'editor-form__field');
  const caption = element('span', 'editor-form__label');
  write(caption, label);
  const line = element('span', 'editor-form__line');
  line.append(control);
  if (unit !== null) {
    const after = element('span', 'editor-form__unit');
    write(after, unit);
    line.append(after);
  }
  root.append(caption, line, note.element);
  note.clearsOnLeaving(root);
  return { element: root, label: caption };
}

/** The cross that takes a row off a form, named and explained by `label`. */
export function removeButton(label: string, key?: string): HTMLButtonElement {
  const remove = button('editor-form__remove', GLYPH.close);
  if (key !== undefined) remove.setAttribute(KEY_ATTRIBUTE, key);
  remove.setAttribute('aria-label', label);
  setTip(remove, label);
  return remove;
}

/** The lines a field of several lines shows before it scrolls, an editor design value. */
const TEXT_LINES_SHOWN = 5;

/** A one-line field whose typed text commits through `settle` on Enter or when the focus leaves it. */
function typedInput(
  key: string,
  label: string,
  className: string,
  settle: (input: HTMLInputElement) => void,
): HTMLInputElement {
  const input = quietTextField(element('input', `editor-form__input ${className}`));
  input.type = 'text';
  input.setAttribute(KEY_ATTRIBUTE, key);
  input.setAttribute('aria-label', label);
  input.addEventListener('change', () => settle(input));
  input.addEventListener('keydown', (event) => {
    // An input method's Enter takes its candidate, and its Esc drops it.
    if (event.isComposing) return;
    if (event.key === 'Enter') settle(input);
    if (event.key !== 'Escape') return;
    if (input.value !== input.defaultValue) {
      event.preventDefault();
      input.value = input.defaultValue;
      input.select();
      return;
    }
    input.closest<HTMLElement>(`[${HOME_ATTRIBUTE}]`)?.focus({ preventScroll: true });
  });
  return input;
}

/** A field of several lines of the map's text: leaving it settles, Enter breaks the line, Esc puts the
 *  held text back and then leaves. */
function typedLines(
  key: string,
  label: string,
  settle: (input: HTMLTextAreaElement) => void,
): HTMLTextAreaElement {
  const input = element('textarea', 'editor-form__input editor-form__text editor-form__lines');
  input.rows = TEXT_LINES_SHOWN;
  input.spellcheck = false;
  input.setAttribute(KEY_ATTRIBUTE, key);
  input.setAttribute('aria-label', label);
  input.addEventListener('change', () => settle(input));
  input.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape' || event.isComposing) return;
    if (input.value !== input.defaultValue) {
      event.preventDefault();
      input.value = input.defaultValue;
      return;
    }
    input.closest<HTMLElement>(`[${HOME_ATTRIBUTE}]`)?.focus({ preventScroll: true });
  });
  return input;
}

/** Shows `text` as the field's value, the one Esc puts back. */
function showText(input: HTMLInputElement | HTMLTextAreaElement, text: string, enabled: boolean): void {
  input.defaultValue = text;
  if (input instanceof HTMLInputElement) setValue(input, text);
  else if (input.value !== text) input.value = text;
  input.disabled = !enabled;
}

const clamp = (value: number, { min, max }: Bounds): number => Math.min(max, Math.max(min, value));

/** What a number field says about a typed value: `clamped` filled with `{value}`, and `unread`. */
export interface TypedTexts {
  readonly clamped: string;
  readonly unread: string;
}

export interface NumberOptions<Value> {
  readonly key: string;
  readonly label: string;
  readonly read: (value: Value) => number | undefined;
  readonly bounds: (value: Value) => Bounds;
  /** The tooltip, filled with the bounds as `{min}` and `{max}`. */
  readonly tip: string;
  readonly note: Note;
  readonly texts: TypedTexts;
  readonly write: (value: number) => void;
  /** How a value shows and reads back: whole numbers, or match time as `mm:ss`. */
  readonly clock?: boolean;
  /** How a time shows where the game prints it otherwise than the match clock, as a countdown. */
  readonly format?: (seconds: number) => string;
  /** The author confirmed a value, the one the field held included. */
  readonly settled?: () => void;
}

/** A whole number or a match time, cut to its bounds as the author confirms it. */
export function numberControl<Value>(
  options: NumberOptions<Value>,
): Control<Value> & { readonly input: HTMLInputElement } {
  const { clock = false, note, texts } = options;
  let held: number | undefined;
  let bounds: Bounds = { min: 0, max: 0 };
  const show = (value: number | undefined) =>
    value === undefined ? '' : (options.format?.(value) ?? shownValue({ clock }, value));
  const input = typedInput(
    options.key,
    options.label,
    clock ? 'editor-form__clock' : 'editor-form__number',
    (node) => {
      const text = node.value;
      const typed = typedNumber(text, clock);
      if (typed === null) {
        const shown = show(held);
        node.value = shown;
        if (text.trim() !== shown) note.say(texts.unread);
        return;
      }
      // A value the author left as it was stays, even one past the bounds the field offers.
      const value = typed === held ? typed : clamp(typed, bounds);
      node.value = show(value);
      if (value !== held) options.write(value);
      options.settled?.();
      if (value !== typed) note.say(formatMessage(texts.clamped, { value: show(value) }));
    },
  );
  input.inputMode = clock ? 'text' : 'numeric';
  return {
    element: input,
    input,
    show(value, enabled) {
      held = options.read(value);
      bounds = options.bounds(value);
      showText(input, show(held), enabled);
      setTip(input, formatMessage(options.tip, { min: show(bounds.min), max: show(bounds.max) }));
    },
  };
}

export interface SelectOptions<Value> {
  readonly key: string;
  readonly label: string;
  readonly read: (value: Value) => string | undefined;
  readonly choices: (value: Value) => readonly DropdownChoice<string>[];
  readonly write: (id: string) => void;
  /** How a stored value the list lacks shows; as it is stored when absent. */
  readonly unknown?: (stored: string) => string;
}

/** One of a list, as the game's dropdowns pick; a value the list lacks shows as it is stored. */
export function selectControl<Value>(
  options: SelectOptions<Value>,
): Control<Value> & { readonly button: HTMLButtonElement } {
  const root = element('span', 'on-res-field editor-form__select');
  const dropdown = dropdownControl<string>({
    label: options.label,
    className: 'on-res-select',
    entries: [],
    active: '',
    onPick: options.write,
  });
  dropdown.button.setAttribute(KEY_ATTRIBUTE, options.key);
  root.append(dropdown.root);
  return {
    element: root,
    button: dropdown.button,
    show(value, enabled) {
      const id = options.read(value) ?? '';
      const choices = options.choices(value);
      const listed = choices.some((choice) => choice.id === id);
      const label = options.unknown?.(id) ?? id;
      dropdown.setEntries(listed || id === '' ? choices : [...choices, { id, label }]);
      dropdown.setActive(id);
      dropdown.setDisabled(!enabled);
    },
  };
}

export interface TextOptions<Value> {
  readonly key: string;
  readonly label: string;
  /** The text in the map's language, and what the field shows while it has none. */
  readonly read: (value: Value) => { readonly text: string; readonly fallback: string };
  /** Whether the line may be written now; else the tooltip says what it waits for. */
  readonly open: (value: Value) => boolean;
  readonly waits: string;
  readonly note: Note;
  /** What the note says while a written line is emptied, before it goes; null where nothing else goes
   *  with it. */
  readonly emptied: string | null;
  readonly write: (text: string) => void;
  /** The longest line the map takes; none where the text has no bound of its own. */
  readonly longest?: number;
  /** A text of several lines: Enter breaks the line and leaving the field writes it. */
  readonly lines?: true;
}

/** A line of the map's own text, written in the map's language. */
export function textControl<Value>(options: TextOptions<Value>): Control<Value> {
  let held = '';
  const settle = (node: HTMLInputElement | HTMLTextAreaElement): void => {
    if (node.value.trim() !== held) options.write(node.value);
  };
  const input =
    options.lines === true
      ? typedLines(options.key, options.label, settle)
      : typedInput(options.key, options.label, 'editor-form__text', settle);
  const { note } = options;
  if (options.longest !== undefined) input.maxLength = options.longest;
  input.addEventListener('input', () => {
    if (options.emptied !== null && held !== '' && input.value.trim() === '') note.say(options.emptied);
    else setHidden(note.element, true);
  });
  return {
    element: input,
    show(value, enabled) {
      const { text, fallback } = options.read(value);
      held = text;
      const open = options.open(value);
      showText(input, text, enabled && open);
      setAttribute(input, 'data-waits', String(enabled && !open));
      input.placeholder = fallback;
      setTip(input, open ? '' : options.waits);
    },
  };
}

export interface SwitchOptions<Value> {
  readonly key: string;
  readonly label: string;
  readonly read: (value: Value) => boolean;
  readonly write: (on: boolean) => void;
}

/** A yes or no of the module, as a switch. */
export function switchControl<Value>(options: SwitchOptions<Value>): Control<Value> {
  const toggle = createSwitch(options.label, '', options.write);
  toggle.element.setAttribute(KEY_ATTRIBUTE, options.key);
  return {
    element: toggle.element,
    show(value, enabled) {
      toggle.update(options.read(value), enabled);
    },
  };
}
