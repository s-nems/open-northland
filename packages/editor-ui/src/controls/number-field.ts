import { element, setHidden, setTip, setValue } from '@open-northland/ui/parts/dom';
import { quietTextField } from '@open-northland/ui/parts/text-field';
import { createNote } from './note.js';
import './controls.css';

export interface NumberField {
  /** The field and, on a line of its own, what it says of a value it refused. */
  readonly input: HTMLInputElement;
  readonly note: HTMLElement;
  show(value: number): void;
}

const WHOLE = /^\s*\d+\s*$/;

/** Esc on a field holding typing puts back `held` and answers the key; on one showing `held`, Esc goes on
 *  to the shell, which leaves the field. */
function putBack(event: KeyboardEvent, input: HTMLInputElement, held: string): void {
  if (input.value === held && !input.validity.badInput) return;
  event.preventDefault();
  setValue(input, held);
  input.select();
}

/**
 * A whole number typed exactly, beside a slider that moves it coarsely. Enter or leaving the field
 * commits; the arrows step by one. A value outside `least` to `most`, or no number at all, is refused:
 * the field keeps what it held and `refusal` says the range on the note's own line, which stands
 * reserved and clears with the next value the field takes.
 */
export function createNumberField(
  label: string,
  tip: string,
  range: { readonly least: number; readonly most: number },
  refusal: string,
  onCommit: (value: number) => void,
): NumberField {
  const input = quietTextField(element('input', 'editor-number'));
  input.type = 'number';
  // It sets the brush, not the map.
  input.dataset.toolSetting = '';
  input.min = String(range.least);
  input.max = String(range.most);
  input.step = '1';
  input.setAttribute('aria-label', label);
  setTip(input, tip);
  const note = createNote(true);
  let held = range.least;
  const say = (text: string | null): void => {
    if (text === null) setHidden(note.element, true);
    else note.say(text);
  };
  const commit = (): void => {
    const typed = WHOLE.test(input.value) ? Number(input.value) : null;
    if (typed === null || typed < range.least || typed > range.most) {
      setValue(input, String(held));
      say(refusal);
      return;
    }
    say(null);
    if (typed === held) return;
    // Held before it is told, so the blur that follows an Enter commits it once.
    held = typed;
    onCommit(typed);
  };
  input.addEventListener('change', commit);
  input.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') commit();
    if (event.key === 'Escape') putBack(event, input, String(held));
  });
  return {
    input,
    note: note.element,
    show(value) {
      if (value !== held) say(null);
      held = value;
      setValue(input, String(value));
    },
  };
}

/** A {@link NumberField} that may stand empty for its default. */
export interface OptionalNumberField {
  readonly input: HTMLInputElement;
  readonly note: HTMLElement;
  /** Show `value`, or an empty field with `placeholder` for null. */
  show(value: number | null, placeholder: string): void;
}

/**
 * A {@link createNumberField} whose empty field stands for a default the placeholder names: emptying it
 * commits null, and an empty field left empty commits nothing, so several values shown as one empty
 * field stay as they were until a number is typed.
 */
export function createOptionalNumberField(
  label: string,
  tip: string,
  range: { readonly least: number; readonly most: number },
  refusal: string,
  onCommit: (value: number | null) => void,
): OptionalNumberField {
  const input = quietTextField(element('input', 'editor-number'));
  input.type = 'number';
  input.dataset.toolSetting = '';
  input.min = String(range.least);
  input.max = String(range.most);
  input.step = '1';
  input.setAttribute('aria-label', label);
  setTip(input, tip);
  const note = createNote(true);
  let held: number | null = null;
  const say = (text: string | null): void => {
    if (text === null) setHidden(note.element, true);
    else note.say(text);
  };
  const commit = (): void => {
    // A number field reads text it cannot take as empty, which its validity tells apart.
    const empty = input.value.trim() === '' && !input.validity.badInput;
    const typed = WHOLE.test(input.value) ? Number(input.value) : null;
    if (!empty && (typed === null || typed < range.least || typed > range.most)) {
      setValue(input, held === null ? '' : String(held));
      say(refusal);
      return;
    }
    say(null);
    if (typed === held) return;
    held = typed;
    onCommit(typed);
  };
  input.addEventListener('change', commit);
  input.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') commit();
    if (event.key === 'Escape') putBack(event, input, held === null ? '' : String(held));
  });
  return {
    input,
    note: note.element,
    show(value, placeholder) {
      if (value !== held) say(null);
      held = value;
      input.placeholder = placeholder;
      setValue(input, value === null ? '' : String(value));
    },
  };
}
