import { button, element, setAttribute, write } from '../../../../../hud/dom/parts/dom.js';
import { quietTextField } from '../../../../../hud/dom/parts/text-field.js';
import { formatMessage } from '../../../../../i18n/index.js';
import { clockText, readClock } from '../../../shell/clock.js';

const ENTER = 'Enter';
const WHOLE = /^\s*\d+\s*$/;

/** The words of a typed value: its confirming button, its bounds and what a value it cannot take
 *  makes it say. */
export interface TypedWords {
  readonly done: string;
  /** `{min}` to `{max}`. */
  readonly bounds: string;
  /** A value past a bound, taken at `{value}`. */
  readonly clamped: string;
  readonly unread: string;
}

/** A whole number from `min` to `max`, or a match time. */
export interface TypedSpec {
  readonly label: string;
  readonly value: number | null;
  readonly min: number;
  readonly max: number;
  readonly clock: boolean;
  readonly words: TypedWords;
  /** What the note under the field says in place of the bounds. */
  readonly hint?: string;
  /** Called while the author types, with what the field reads now; null for what it cannot read. */
  readonly typing?: (value: number | null) => void;
  readonly done: (value: number) => void;
}

/**
 * A typed number or time and its „Gotowe” (UI.md "Opened rule"): Enter or the button take it, a value
 * past a bound takes the bound and says so before it is taken, and what the field cannot read says
 * that instead. A time reads `mm:ss`, `h:mm:ss` or plain seconds.
 */
export function typedValue(spec: TypedSpec): {
  readonly element: HTMLElement;
  readonly input: HTMLInputElement;
} {
  const root = element('div', 'editor-slot-menu__typed');
  const line = element('div', 'editor-slot-menu__entry');
  const input = quietTextField(element('input', 'editor-slot-menu__input'));
  input.type = 'text';
  input.inputMode = spec.clock ? 'text' : 'numeric';
  input.setAttribute('aria-label', spec.label);
  const shown = (value: number) => (spec.clock ? clockText(value) : String(value));
  input.value = spec.value === null ? '' : shown(spec.value);
  const ok = button('on-button on-button--primary');
  write(ok, spec.words.done);
  line.append(input, ok);
  const note = element('p', 'editor-note');
  note.setAttribute('role', 'status');
  write(note, spec.hint ?? formatMessage(spec.words.bounds, { min: shown(spec.min), max: shown(spec.max) }));
  root.append(line, note);

  const read = (): number | null => {
    const text = input.value;
    return spec.clock ? readClock(text) : WHOLE.test(text) ? Number(text) : null;
  };
  input.addEventListener('input', () => spec.typing?.(read()));
  const take = (): void => {
    const typed = read();
    if (typed === null) {
      write(note, spec.words.unread);
      return;
    }
    const value = Math.min(spec.max, Math.max(spec.min, typed));
    if (value !== typed) {
      input.value = shown(value);
      write(note, formatMessage(spec.words.clamped, { value: shown(value) }));
      spec.typing?.(value);
      return;
    }
    spec.done(value);
  };
  input.addEventListener('keydown', (event) => {
    if (event.key !== ENTER) return;
    event.preventDefault();
    take();
  });
  ok.addEventListener('click', take);
  return { element: root, input };
}

/** A line of the map's text in its language, the language's tag beside it. */
export interface TextSpec {
  readonly label: string;
  readonly text: string;
  readonly tag: string;
  readonly done: string;
  readonly take: (text: string) => void;
}

export function typedText(spec: TextSpec): {
  readonly element: HTMLElement;
  readonly input: HTMLInputElement;
} {
  const line = element('div', 'editor-slot-menu__entry');
  const tag = element('span', 'editor-slot-menu__tag');
  write(tag, spec.tag);
  const input = quietTextField(element('input', 'editor-slot-menu__input editor-slot-menu__input--text'));
  input.type = 'text';
  input.value = spec.text;
  input.setAttribute('aria-label', spec.label);
  const ok = button('on-button on-button--primary');
  write(ok, spec.done);
  line.append(tag, input, ok);
  input.addEventListener('keydown', (event) => {
    if (event.key !== ENTER) return;
    event.preventDefault();
    spec.take(input.value);
  });
  ok.addEventListener('click', () => spec.take(input.value));
  return { element: line, input };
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
  readonly take: (mask: number) => void;
}

export function maskChecklist(spec: MaskSpec): {
  readonly element: HTMLElement;
  readonly first: HTMLElement | null;
} {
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
  ok.addEventListener('click', () => spec.take(mask));
  root.append(list, ok);
  return { element: root, first: boxes[0]?.box ?? null };
}
