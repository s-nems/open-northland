import { INT32_MAX } from '@open-northland/data/map-format';
import { button, element, setAttribute, write } from '../../../../../hud/dom/parts/dom.js';
import { quietTextField } from '../../../../../hud/dom/parts/text-field.js';
import { formatMessage } from '../../../../../i18n/index.js';
import { clockText, readClock } from '../../../shell/clock.js';
import type { Pending } from './editing.js';

const ENTER = 'Enter';
const TAB = 'Tab';
const WHOLE = /^\s*-?\d+\s*$/;

/** The words of a typed value: its confirming button, its bounds, and why a value is refused. */
export interface TypedWords {
  readonly done: string;
  /** `{min}` to `{max}`. */
  readonly bounds: string;
  /** `{min}` and up, for a value whose top is only the format's whole-number cap. */
  readonly from: string;
  readonly notWhole: string;
  readonly notTime: string;
  /** `{min}`. */
  readonly below: string;
  /** `{max}`. */
  readonly above: string;
}

/** The bounds of a typed value and whether it reads as a match time. */
export interface TypedBounds {
  readonly min: number;
  readonly max: number;
  readonly clock: boolean;
}

/** What a typed text holds: a value inside its bounds, or why it is refused. */
export type Typed = { readonly value: number } | { readonly refused: string };

/** How a value of `bounds` shows: as a match time or a whole number. */
export const shownValue = (bounds: TypedBounds, value: number): string =>
  bounds.clock ? clockText(value) : String(value);

/** What `text` holds as a whole number, or a time as `mm:ss`, `h:mm:ss` or plain seconds, inside
 *  `bounds`; the refusal names the reason. */
export function readTyped(text: string, bounds: TypedBounds, words: TypedWords): Typed {
  const read = bounds.clock ? readClock(text) : WHOLE.test(text) ? Number(text) : null;
  if (read === null) return { refused: bounds.clock ? words.notTime : words.notWhole };
  if (read < bounds.min)
    return { refused: formatMessage(words.below, { min: shownValue(bounds, bounds.min) }) };
  if (read > bounds.max)
    return { refused: formatMessage(words.above, { max: shownValue(bounds, bounds.max) }) };
  return { value: read };
}

/** A whole number from `min` to `max`, or a match time. */
export interface TypedSpec extends TypedBounds {
  readonly label: string;
  readonly value: number | null;
  readonly words: TypedWords;
  /** What the note under the field says in place of the bounds. */
  readonly hint?: string;
  /** Called while the author types, with what the field reads now; null for what it refuses. */
  readonly typing?: (value: number | null) => void;
  readonly done: (value: number) => void;
  /** Tab on a field the author left as it was: back to where the popover came from. */
  readonly leave?: () => void;
}

/** A typed value's field and how its popover reads it when the author leaves it. */
export interface TypedField {
  readonly element: HTMLElement;
  readonly input: HTMLInputElement;
  /** The value the field holds, or null while it refuses it, the note saying why. */
  read(): number | null;
  /** Whether the author typed over what the slot holds. */
  changed(): boolean;
  /** Take the value; false while the field refuses it. */
  take(): boolean;
}

/**
 * A typed number or time and its „Gotowe”: Enter, the button or Tab take it; a
 * value it refuses stays in the field with the reason in the note. Tab on a field left as it was goes
 * back where the popover came from. A time reads `mm:ss`, `h:mm:ss` or plain seconds.
 */
export function typedValue(spec: TypedSpec): TypedField {
  const root = element('div', 'editor-slot-menu__typed');
  const line = element('div', 'editor-slot-menu__entry');
  const input = quietTextField(element('input', 'editor-textfield editor-slot-menu__input'));
  input.type = 'text';
  input.inputMode = spec.clock ? 'text' : 'numeric';
  input.setAttribute('aria-label', spec.label);
  const held = spec.value === null ? '' : shownValue(spec, spec.value);
  input.value = held;
  const ok = button('on-button on-button--primary');
  write(ok, spec.words.done);
  line.append(input, ok);
  const note = element('p', 'editor-note');
  note.setAttribute('role', 'status');
  const min = shownValue(spec, spec.min);
  const hint =
    spec.hint ??
    (spec.max >= INT32_MAX
      ? formatMessage(spec.words.from, { min })
      : formatMessage(spec.words.bounds, { min, max: shownValue(spec, spec.max) }));
  write(note, hint);
  root.append(line, note);

  const read = (): number | null => {
    const typed = readTyped(input.value, spec, spec.words);
    setAttribute(input, 'aria-invalid', String('refused' in typed));
    write(note, 'refused' in typed ? typed.refused : hint);
    return 'refused' in typed ? null : typed.value;
  };
  input.addEventListener('input', () => spec.typing?.(read()));
  const take = (): boolean => {
    const value = read();
    if (value !== null) spec.done(value);
    return value !== null;
  };
  input.addEventListener('keydown', (event) => {
    if (event.key === ENTER) {
      event.preventDefault();
      take();
    } else if (event.key === TAB && !event.shiftKey && spec.leave !== undefined) {
      event.preventDefault();
      if (input.value !== held) take();
      else spec.leave();
    }
  });
  ok.addEventListener('click', () => take());
  return { element: root, input, read, changed: () => input.value !== held, take };
}

/** A line of the map's text in its language, the language's tag beside it. */
export interface TextSpec {
  readonly label: string;
  readonly text: string;
  readonly tag: string;
  readonly done: string;
  readonly take: (text: string) => void;
  /** Tab on a field the author left as it was: back to where the popover came from. */
  readonly leave: () => void;
}

/** A line of the map's text: Enter, the button or Tab take it, as a text the slot then names. */
export function typedText(spec: TextSpec): {
  readonly element: HTMLElement;
  readonly input: HTMLInputElement;
  readonly pending: Pending;
} {
  const line = element('div', 'editor-slot-menu__entry');
  const tag = element('span', 'editor-slot-menu__tag');
  write(tag, spec.tag);
  const input = quietTextField(
    element('input', 'editor-textfield editor-slot-menu__input editor-slot-menu__input--text'),
  );
  input.type = 'text';
  input.value = spec.text;
  input.setAttribute('aria-label', spec.label);
  const ok = button('on-button on-button--primary');
  write(ok, spec.done);
  line.append(tag, input, ok);
  const changed = (): boolean => input.value !== spec.text;
  const take = (): boolean => {
    spec.take(input.value);
    return true;
  };
  input.addEventListener('keydown', (event) => {
    if (event.key === ENTER) {
      event.preventDefault();
      take();
    } else if (event.key === TAB && !event.shiftKey) {
      event.preventDefault();
      if (changed()) take();
      else spec.leave();
    }
  });
  ok.addEventListener('click', take);
  return { element: line, input, pending: { changed, take } };
}

/** A line of script text, as {@link TextSpec} takes it without a language; `take` answers false for a
 *  text it refuses, the popover staying open. */
export interface ScriptLineSpec extends Omit<TextSpec, 'tag' | 'take'> {
  readonly take: (text: string) => boolean;
}

/** One line of script text in a field that wraps and grows with it, so a long line shows whole: Enter,
 *  the button or Tab take it, and a line break typed or pasted becomes a space. */
export function typedScriptLine(spec: ScriptLineSpec): {
  readonly element: HTMLElement;
  readonly input: HTMLTextAreaElement;
  readonly pending: Pending;
} {
  const line = element('div', 'editor-slot-menu__entry editor-slot-menu__entry--script');
  const input = quietTextField(
    element('textarea', 'editor-textfield editor-slot-menu__input editor-slot-menu__input--script'),
  );
  input.rows = 1;
  input.value = spec.text;
  input.setAttribute('aria-label', spec.label);
  const ok = button('on-button on-button--primary');
  write(ok, spec.done);
  line.append(input, ok);
  const grow = (): void => {
    input.style.height = 'auto';
    // The border lies outside the scrolled height.
    input.style.height = `${input.scrollHeight + input.offsetHeight - input.clientHeight}px`;
  };
  input.addEventListener('input', () => {
    if (/[\r\n]/.test(input.value)) input.value = input.value.replace(/[\r\n]+/g, ' ');
    grow();
  });
  requestAnimationFrame(grow);
  const changed = (): boolean => input.value !== spec.text;
  const take = (): boolean => spec.take(input.value);
  input.addEventListener('keydown', (event) => {
    if (event.key === ENTER) {
      event.preventDefault();
      take();
    } else if (event.key === TAB && !event.shiftKey) {
      event.preventDefault();
      if (changed()) take();
      else spec.leave();
    }
  });
  ok.addEventListener('click', take);
  return { element: line, input, pending: { changed, take } };
}

/** One of a few words, pressed when the slot holds it. */
export interface WordChoice {
  readonly label: string;
  readonly chosen: boolean;
  readonly pick: () => void;
}

/** A row of buttons, one per word, as an attitude or an info line is picked. */
export function wordRow(choices: readonly WordChoice[], label: string): HTMLElement {
  const row = element('div', 'editor-slot-menu__words');
  row.setAttribute('role', 'group');
  row.setAttribute('aria-label', label);
  for (const choice of choices) {
    const control = button('on-button');
    write(control, choice.label);
    setAttribute(control, 'aria-pressed', String(choice.chosen));
    control.addEventListener('click', choice.pick);
    row.append(control);
  }
  return row;
}

/** A bit of a mask, as its value in the mask, and its words. */
export interface MaskBit {
  readonly flag: number;
  readonly label: string;
}

/** A mask's bits as a checklist, presets that set it at once, and „Gotowe”, which takes it. */
export interface MaskSpec {
  readonly label: string;
  readonly value: number;
  readonly bits: readonly MaskBit[];
  readonly presets: readonly { readonly mask: number; readonly label: string }[];
  readonly presetsLabel: string;
  readonly done: string;
  /** Whether the field stores the mask as a signed number, which a mask with its top bit set reads
   *  as negative. */
  readonly signed: boolean;
  readonly take: (mask: number) => void;
}

export function maskChecklist(spec: MaskSpec): HTMLElement {
  const root = element('div', 'editor-slot-menu__mask');
  let mask = spec.value >>> 0;
  const boxes = spec.bits.map(({ flag, label }) => {
    const row = element('label', 'editor-slot-menu__check');
    const box = element('input', '');
    box.type = 'checkbox';
    const text = element('span', '');
    write(text, label);
    row.append(box, text);
    box.addEventListener('change', () => {
      mask = (box.checked ? mask | flag : mask & ~flag) >>> 0;
    });
    return { flag, box, row };
  });
  const show = () => {
    for (const { flag, box } of boxes) box.checked = (mask & flag) !== 0;
  };
  show();
  if (spec.presets.length > 0) {
    const heading = element('span', 'editor-slot-menu__label');
    write(heading, spec.presetsLabel);
    root.append(
      heading,
      wordRow(
        spec.presets.map((preset) => ({
          label: preset.label,
          chosen: preset.mask === mask,
          pick: () => {
            mask = preset.mask >>> 0;
            show();
          },
        })),
        spec.presetsLabel,
      ),
    );
  }
  const list = element('div', 'editor-slot-menu__checks');
  list.setAttribute('role', 'group');
  list.setAttribute('aria-label', spec.label);
  list.append(...boxes.map((each) => each.row));
  const ok = button('on-button on-button--primary');
  write(ok, spec.done);
  ok.addEventListener('click', () => spec.take(spec.signed ? mask | 0 : mask));
  root.append(list, ok);
  return root;
}
