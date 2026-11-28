import { MAX_LABEL_CHARS } from '@open-northland/data/map-format';
import { element, setAttribute, write } from '../../../../../hud/dom/parts/dom.js';
import { quietTextField } from '../../../../../hud/dom/parts/text-field.js';
import { openEditorDialog } from '../../../shell/dialog.js';
import { readTyped, shownValue, type TypedBounds, type TypedWords } from './inputs.js';

/** Design px of the dialog, an editor design value (the mockup's narrow dialog). */
const NARROW_WIDTH = 440;

/** A number the dialog asks above the name, as a new place's position and size. */
export interface NumberField {
  readonly label: string;
  readonly value: number;
  readonly bounds: TypedBounds;
  /** The author typed a value the field takes. */
  readonly changed: (value: number) => void;
}

export interface NameDialogSpec {
  readonly title: string;
  readonly subtitle?: string;
  /** The field's caption. */
  readonly label: string;
  /** The name the field proposes, selected for typing over. */
  readonly proposed: string;
  readonly confirm: string;
  readonly cancel: string;
  readonly closeLabel: string;
  readonly scale: number;
  readonly numbers?: readonly NumberField[];
  /** What the note under the numbers says while they hold what they take. */
  readonly hint?: string;
  /** Whether a thing of the same kind has the name already. */
  readonly taken: (name: string) => boolean;
  readonly words: TypedWords & { readonly taken: string };
  /** The author confirmed with the name typed, ends trimmed; an empty one is the proposed name. */
  readonly named: (name: string) => void;
  /** After the dialog closed, confirmed or not. */
  readonly closed: () => void;
}

/**
 * The dialog that names a new group, tribute, signal or place (the mockup's „Nowa grupa”, „Nazwij
 * punkt”): the proposed name selected for typing over, a number above it beside the note that says why
 * it is refused, and a name a thing of the kind has already refused too; the primary button waits
 * while anything is refused. Enter or the primary button confirm; Esc and „Anuluj” leave nothing made.
 */
export function openNameDialog(spec: NameDialogSpec): { close(): void } {
  const input = quietTextField(element('input', 'editor-textfield editor-slot-menu__input'));
  const nameOf = (): string => input.value.trim() || spec.proposed;
  const dialog = openEditorDialog({
    title: spec.title,
    ...(spec.subtitle === undefined ? {} : { subtitle: spec.subtitle }),
    width: NARROW_WIDTH,
    scale: spec.scale,
    closeLabel: spec.closeLabel,
    closed: spec.closed,
    actions: { cancel: spec.cancel, primary: { label: spec.confirm, run: () => spec.named(nameOf()) } },
  });
  const refused = new Set<HTMLInputElement>();
  const nameNote = element('p', 'editor-note');
  nameNote.setAttribute('role', 'status');
  const settle = (): void => {
    const taken = spec.taken(nameOf());
    setAttribute(input, 'aria-invalid', String(taken));
    write(nameNote, taken ? spec.words.taken : '');
    nameNote.hidden = !taken;
    dialog.primary.disabled = taken || refused.size > 0;
  };

  const numbers = element('div', 'editor-name-dialog__numbers');
  for (const field of spec.numbers ?? []) {
    const row = element('label', 'editor-name-dialog__number');
    const caption = element('span', '');
    write(caption, field.label);
    const typed = quietTextField(element('input', 'editor-textfield editor-slot-menu__input'));
    typed.type = 'text';
    typed.inputMode = 'numeric';
    typed.value = shownValue(field.bounds, field.value);
    const note = element('small', 'editor-name-dialog__refusal');
    note.setAttribute('role', 'status');
    typed.addEventListener('input', () => {
      const read = readTyped(typed.value, field.bounds, spec.words);
      if ('refused' in read) refused.add(typed);
      else {
        refused.delete(typed);
        field.changed(read.value);
      }
      setAttribute(typed, 'aria-invalid', String('refused' in read));
      write(note, 'refused' in read ? read.refused : '');
      settle();
    });
    row.append(caption, typed, note);
    numbers.append(row);
  }
  const hint = element('p', 'editor-note');
  write(hint, spec.hint ?? '');
  hint.hidden = spec.hint === undefined;
  const field = element('label', 'editor-name-dialog__field');
  const caption = element('span', '');
  write(caption, spec.label);
  input.type = 'text';
  input.maxLength = MAX_LABEL_CHARS;
  input.value = spec.proposed;
  input.addEventListener('input', settle);
  field.append(caption, input, nameNote);
  dialog.body.append(...(spec.numbers === undefined ? [] : [numbers]), hint, field);
  settle();
  // The name is what the dialog asks for, so it takes the keyboard at once.
  input.focus();
  input.select();
  return { close: dialog.close };
}
