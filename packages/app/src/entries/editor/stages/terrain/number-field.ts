import { element, setHidden, setTip, setValue, write } from '../../../../hud/dom/parts/dom.js';
import { quietTextField } from '../../../../hud/dom/parts/text-field.js';

export interface NumberField {
  /** The field and, on a line of its own, what it says of a value it refused. */
  readonly input: HTMLInputElement;
  readonly note: HTMLElement;
  show(value: number): void;
}

const WHOLE = /^\s*\d+\s*$/;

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
  input.min = String(range.least);
  input.max = String(range.most);
  input.step = '1';
  input.setAttribute('aria-label', label);
  setTip(input, tip);
  const note = element('p', 'editor-terrain__refusal');
  note.setAttribute('role', 'status');
  let held = range.least;
  const say = (text: string | null): void => {
    write(note, text ?? '');
    note.classList.toggle('editor-terrain__refusal--said', text !== null);
  };
  const commit = (): void => {
    const typed = WHOLE.test(input.value) ? Number(input.value) : null;
    if (typed === null || typed < range.least || typed > range.most) {
      setValue(input, String(held));
      say(refusal);
      return;
    }
    say(null);
    if (typed !== held) onCommit(typed);
  };
  input.addEventListener('change', commit);
  input.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') commit();
  });
  setHidden(note, false);
  return {
    input,
    note,
    show(value) {
      if (value !== held) say(null);
      held = value;
      setValue(input, String(value));
    },
  };
}
