import type { Bounds, Siege, SiegePoint } from '@open-northland/editor/rules';
import { element, setTip, setValue, write } from '../../../../../hud/dom/parts/dom.js';
import { type DropdownChoice, dropdownControl } from '../../../../../hud/dom/parts/dropdown.js';
import { quietTextField } from '../../../../../hud/dom/parts/text-field.js';
import { formatMessage } from '../../../../../i18n/index.js';
import { clockText, readClock } from './clock.js';

/**
 * A control of an add-on form: it shows a value of the module, and writes the author's change as one
 * edit. Typed values commit on Enter or when the focus leaves them, Esc puts back what the map holds,
 * and a value outside its bounds takes the nearest bound.
 */
export interface Control {
  readonly element: HTMLElement;
  /** Show what `siege` holds, and whether the author may change it now. */
  show(siege: Siege, enabled: boolean): void;
}

/** The attribute a control's focusable part carries, which finds it again in a form drawn anew. */
export const KEY_ATTRIBUTE = 'data-key';

/** A label over a control, with the unit after it. */
export function field(label: string, control: HTMLElement, unit: string | null = null): HTMLElement {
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
  root.append(caption, line);
  return root;
}

/** A one-line field whose typed text commits through `settle` on Enter or when the focus leaves it;
 *  Esc puts back `shown`. */
function typedInput(
  key: string,
  label: string,
  className: string,
  settle: (input: HTMLInputElement) => void,
) {
  const input = quietTextField(element('input', `editor-addon__input ${className}`));
  input.type = 'text';
  input.setAttribute(KEY_ATTRIBUTE, key);
  input.setAttribute('aria-label', label);
  input.addEventListener('change', () => settle(input));
  input.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') settle(input);
    if (event.key !== 'Escape') return;
    input.value = input.defaultValue;
    input.blur();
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

export interface NumberOptions {
  readonly key: string;
  readonly label: string;
  readonly read: (siege: Siege) => number | undefined;
  readonly bounds: (siege: Siege) => Bounds;
  /** The tooltip, filled with the bounds as `{min}` and `{max}`. */
  readonly tip: string;
  readonly write: (value: number) => void;
  /** How a value shows and reads back: whole numbers, or match time as `mm:ss`. */
  readonly clock?: boolean;
}

/** A number of the module. */
export function numberControl(options: NumberOptions): Control & { readonly input: HTMLInputElement } {
  const { clock = false } = options;
  let held: number | undefined;
  let bounds: Bounds = { min: 0, max: 0 };
  const show = (value: number) => (clock ? clockText(value) : String(value));
  const input = typedInput(
    options.key,
    options.label,
    clock ? 'editor-addon__clock' : 'editor-addon__number',
    (node) => {
      const typed = clock ? readClock(node.value) : WHOLE.test(node.value) ? Number(node.value) : null;
      const value = typed === null ? held : clamp(typed, bounds);
      if (value === undefined) return;
      node.value = show(value);
      if (value !== held) options.write(value);
    },
  );
  input.inputMode = clock ? 'text' : 'numeric';
  return {
    element: input,
    input,
    show(siege, enabled) {
      held = options.read(siege);
      bounds = options.bounds(siege);
      showText(input, held === undefined ? '' : show(held), enabled);
      setTip(input, formatMessage(options.tip, { min: show(bounds.min), max: show(bounds.max) }));
    },
  };
}

export interface PointOptions {
  readonly key: string;
  readonly label: string;
  readonly read: (siege: Siege) => SiegePoint | undefined;
  /** The largest node of the map on each axis. */
  readonly last: SiegePoint;
  readonly tip: string;
  readonly write: (point: SiegePoint) => void;
}

/** A node of the map, x and y in hexes. */
export function pointControl(options: PointOptions): Control {
  const root = element('span', 'editor-addon__point');
  let held: SiegePoint | undefined;
  const axis = (name: 'x' | 'y') => {
    const control = numberControl({
      key: `${options.key}.${name}`,
      label: `${options.label}: ${name}`,
      read: (siege) => options.read(siege)?.[name],
      bounds: () => ({ min: 0, max: options.last[name] }),
      tip: options.tip,
      write: (value) => {
        if (held !== undefined) options.write({ ...held, [name]: value });
      },
    });
    const caption = element('span', 'editor-addon__axis');
    write(caption, name);
    root.append(caption, control.element);
    return control;
  };
  const x = axis('x');
  const y = axis('y');
  const tip = formatMessage(options.tip, { x: options.last.x, y: options.last.y });
  return {
    element: root,
    show(siege, enabled) {
      held = options.read(siege);
      x.show(siege, enabled);
      y.show(siege, enabled);
      setTip(x.input, tip);
      setTip(y.input, tip);
    },
  };
}

export interface SelectOptions {
  readonly key: string;
  readonly label: string;
  readonly read: (siege: Siege) => string | undefined;
  readonly choices: (siege: Siege) => readonly DropdownChoice<string>[];
  readonly write: (id: string) => void;
}

/** One of a list, as the game's dropdowns pick; a value the list lacks shows as it is stored. */
export function selectControl(options: SelectOptions): Control {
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
    show(siege, enabled) {
      const value = options.read(siege) ?? '';
      const choices = options.choices(siege);
      const listed = choices.some((choice) => choice.id === value);
      dropdown.setEntries(listed || value === '' ? choices : [...choices, { id: value, label: value }]);
      dropdown.setActive(value);
      dropdown.setDisabled(!enabled);
    },
  };
}

export interface TextOptions {
  readonly key: string;
  readonly label: string;
  /** The text in the map's language, and what the field shows while it has none. */
  readonly read: (siege: Siege) => { readonly text: string; readonly fallback: string };
  /** Whether the line may be written now; else the tooltip says what it waits for. */
  readonly open: (siege: Siege) => boolean;
  readonly waits: string;
  readonly write: (text: string) => void;
}

/** A line of the map's own text, written in the map's language. */
export function textControl(options: TextOptions): Control {
  let held = '';
  const input = typedInput(options.key, options.label, 'editor-addon__text', (node) => {
    if (node.value.trim() !== held) options.write(node.value);
  });
  return {
    element: input,
    show(siege, enabled) {
      const { text, fallback } = options.read(siege);
      held = text;
      const open = options.open(siege);
      showText(input, text, enabled && open);
      input.placeholder = fallback;
      setTip(input, open ? '' : options.waits);
    },
  };
}
