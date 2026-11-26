import type { Bounds, ModuleNode } from '@open-northland/editor/rules';
import { GLYPH } from '../../../../../hud/dom/icons.js';
import {
  button,
  element,
  setAttribute,
  setHidden,
  setTip,
  setValue,
  write,
} from '../../../../../hud/dom/parts/dom.js';
import { type DropdownChoice, dropdownControl } from '../../../../../hud/dom/parts/dropdown.js';
import { createSwitch } from '../../../../../hud/dom/parts/switch.js';
import { quietTextField } from '../../../../../hud/dom/parts/text-field.js';
import { formatMessage } from '../../../../../i18n/index.js';
import { clockText, readClock } from '../../../shell/clock.js';

/**
 * A control of an add-on form: it shows a value of the module, and writes the author's change as one
 * edit. Typed values commit on Enter or when the focus leaves them, the first Esc puts back what the
 * map holds and the next one leaves the field for the form, and a value outside its bounds takes the
 * nearest bound and says so.
 */
export interface Control<Value> {
  readonly element: HTMLElement;
  /** Show what `value`, the module or the part of the map the form edits, holds, and whether the author
   *  may change it now. */
  show(value: Value, enabled: boolean): void;
}

/** The attribute a control's focusable part carries, which finds it again in a form drawn anew. */
export const KEY_ATTRIBUTE = 'data-key';
/** The attribute of the form that takes the focus when Esc leaves one of its fields. */
export const HOME_ATTRIBUTE = 'data-esc-home';
/** The class of every note of a form, which a new edit clears. */
export const NOTE_CLASS = 'editor-addon__note';

/** A line beside a control that says what the map refused, or how a typed value was taken. */
export interface Note {
  readonly element: HTMLElement;
  say(text: string): void;
  /** Watch `container`: the note goes once the focus leaves it, unless the leaving said it. */
  clearsOnLeaving(container: HTMLElement): void;
}

/** A note; one that `reserves` keeps its line while silent, so what it says later shifts nothing. */
export function createNote(reserves = false): Note {
  const line = element('p', reserves ? `${NOTE_CLASS} ${NOTE_CLASS}--reserved` : NOTE_CLASS);
  line.setAttribute('role', 'status');
  line.hidden = true;
  // A field that commits as the focus leaves it says its note in that same task; that note stays.
  let fresh = false;
  return {
    element: line,
    say(text) {
      write(line, text);
      setHidden(line, false);
      fresh = true;
      setTimeout(() => {
        fresh = false;
      });
    },
    clearsOnLeaving(container) {
      container.addEventListener('focusout', (event) => {
        const next = event.relatedTarget;
        if (!fresh && !(next instanceof Node && container.contains(next))) setHidden(line, true);
      });
    },
  };
}

/** A label over a control, the unit after it and its note under it. */
export function field(
  label: string,
  control: HTMLElement,
  unit: string | null,
  note: Note,
): { readonly element: HTMLElement; readonly label: HTMLElement } {
  const root = element('div', 'editor-addon__field');
  const caption = element('span', 'editor-addon__label');
  write(caption, label);
  const line = element('span', 'editor-addon__line');
  line.append(control);
  if (unit !== null) {
    const after = element('span', 'editor-addon__unit');
    write(after, unit);
    line.append(after);
  }
  root.append(caption, line, note.element);
  note.clearsOnLeaving(root);
  return { element: root, label: caption };
}

/** A one-line field whose typed text commits through `settle` on Enter or when the focus leaves it. */
function typedInput(
  key: string,
  label: string,
  className: string,
  settle: (input: HTMLInputElement) => void,
): HTMLInputElement {
  const input = quietTextField(element('input', `editor-addon__input ${className}`));
  input.type = 'text';
  input.setAttribute(KEY_ATTRIBUTE, key);
  input.setAttribute('aria-label', label);
  input.addEventListener('change', () => settle(input));
  input.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') settle(input);
    if (event.key !== 'Escape') return;
    if (input.value !== input.defaultValue) {
      input.value = input.defaultValue;
      input.select();
      return;
    }
    input.closest<HTMLElement>(`[${HOME_ATTRIBUTE}]`)?.focus({ preventScroll: true });
  });
  return input;
}

/** Shows `text` as the field's value, the one Esc puts back. */
function showText(input: HTMLInputElement, text: string, enabled: boolean): void {
  input.defaultValue = text;
  setValue(input, text);
  input.disabled = !enabled;
}

const clamp = (value: number, { min, max }: Bounds): number => Math.min(max, Math.max(min, value));
const WHOLE = /^\s*-?\d+\s*$/;
/** Two whole numbers apart, as a pasted „x, y” holds them. */
const PAIR = /^\s*(\d+)\s*[,;\s]\s*(\d+)\s*$/;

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
  /** Takes two numbers typed or pasted at once, as a point's „x, y”. */
  readonly pair?: (first: number, second: number) => void;
  /** The author confirmed a value, the one the field held included. */
  readonly settled?: () => void;
}

/** A number of the module. */
export function numberControl<Value>(
  options: NumberOptions<Value>,
): Control<Value> & { readonly input: HTMLInputElement } {
  const { clock = false, note, texts } = options;
  let held: number | undefined;
  let bounds: Bounds = { min: 0, max: 0 };
  const show = (value: number | undefined) =>
    value === undefined ? '' : clock ? clockText(value) : String(value);
  const input = typedInput(
    options.key,
    options.label,
    clock ? 'editor-addon__clock' : 'editor-addon__number',
    (node) => {
      const text = node.value;
      const both = options.pair === undefined ? null : PAIR.exec(text);
      if (options.pair !== undefined && both !== null) {
        node.value = show(held);
        options.pair(Number(both[1]), Number(both[2]));
        return;
      }
      const typed = clock ? readClock(text) : WHOLE.test(text) ? Number(text) : null;
      if (typed === null) {
        const shown = show(held);
        node.value = shown;
        if (text.trim() !== shown) note.say(texts.unread);
        return;
      }
      const value = clamp(typed, bounds);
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

export interface PointOptions<Value> {
  readonly key: string;
  readonly label: string;
  readonly read: (value: Value) => ModuleNode | undefined;
  /** The largest node of the map on each axis. */
  readonly last: ModuleNode;
  readonly tip: string;
  readonly note: Note;
  readonly texts: TypedTexts;
  readonly write: (point: ModuleNode) => void;
  /** Whether the form filled the point in and the author has not set it yet, and the mark that says
   *  so. */
  readonly unset: () => boolean;
  readonly unsetMark: UnsetMark;
  readonly settled: () => void;
  /** The unit after the two fields, before the tag of a point to set. */
  readonly unit?: string;
  readonly pick: PointPick;
}

/** „Wskaż na mapie” of a point: its label, and the pick that writes the node clicked and gives the
 *  keyboard `back` once it ended. */
export interface PointPick {
  readonly label: string;
  readonly run: (write: (point: ModuleNode) => void, back: () => void) => void;
}

/** The tag of a value the form filled in that the author has not set yet, and its tooltip. */
export interface UnsetMark {
  readonly text: string;
  readonly tip: string;
}

/** A node of the map, x and y in hexes; either field takes a pasted „x, y”, and „Wskaż na mapie” the
 *  node clicked. */
export function pointControl<Value>(options: PointOptions<Value>): Control<Value> {
  const root = element('span', 'editor-addon__point');
  const mark = element('span', 'editor-addon__unset');
  write(mark, options.unsetMark.text);
  setTip(mark, options.unsetMark.tip);
  let held: ModuleNode | undefined;
  const lastOf = (name: 'x' | 'y'): Bounds => ({ min: 0, max: options.last[name] });
  const put = (point: ModuleNode) => {
    options.write(point);
    options.settled();
  };
  const axis = (name: 'x' | 'y') => {
    const control = numberControl<Value>({
      key: `${options.key}.${name}`,
      label: `${options.label}: ${name}`,
      read: (value) => options.read(value)?.[name],
      bounds: () => lastOf(name),
      tip: options.tip,
      note: options.note,
      texts: options.texts,
      write: (value) => {
        if (held !== undefined) options.write(name === 'x' ? { ...held, x: value } : { ...held, y: value });
      },
      pair: (x, y) => {
        const point = { x: clamp(x, lastOf('x')), y: clamp(y, lastOf('y')) };
        put(point);
        if (point.x !== x || point.y !== y)
          options.note.say(formatMessage(options.texts.clamped, { value: `${point.x}, ${point.y}` }));
      },
      settled: options.settled,
    });
    const caption = element('span', 'editor-addon__axis');
    write(caption, name);
    root.append(caption, control.element);
    return control;
  };
  const x = axis('x');
  const y = axis('y');
  if (options.unit !== undefined) {
    const unit = element('span', 'editor-addon__unit');
    write(unit, options.unit);
    root.append(unit);
  }
  const pick = button('on-button editor-addon__pick', GLYPH.crosshair);
  pick.setAttribute('aria-label', options.pick.label);
  setTip(pick, options.pick.label);
  pick.addEventListener('click', () => {
    if (!pick.disabled) options.pick.run(put, () => pick.focus({ preventScroll: true }));
  });
  root.append(pick, mark);
  const tip = formatMessage(options.tip, { x: options.last.x, y: options.last.y });
  return {
    element: root,
    show(value, enabled) {
      held = options.read(value);
      x.show(value, enabled);
      y.show(value, enabled);
      setTip(x.input, tip);
      setTip(y.input, tip);
      pick.disabled = !enabled;
      const unset = options.unset();
      setAttribute(root, 'data-unset', String(unset));
      setHidden(mark, !unset);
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
export function selectControl<Value>(options: SelectOptions<Value>): Control<Value> {
  const root = element('span', 'on-res-field editor-addon__select');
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
}

/** A line of the map's own text, written in the map's language. */
export function textControl<Value>(options: TextOptions<Value>): Control<Value> {
  let held = '';
  const input = typedInput(options.key, options.label, 'editor-addon__text', (node) => {
    if (node.value.trim() !== held) options.write(node.value);
  });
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
