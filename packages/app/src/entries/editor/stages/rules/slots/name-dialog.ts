import { MAX_LABEL_CHARS } from '@open-northland/data/map-format';
import { element, write } from '../../../../../hud/dom/parts/dom.js';
import { quietTextField } from '../../../../../hud/dom/parts/text-field.js';
import { openEditorDialog } from '../../../shell/dialog.js';

/** Design px of the dialog, an editor design value (the mockup's narrow dialog). */
const NARROW_WIDTH = 440;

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
  /** What stands above the name: a place's position and size, typed and drawn as typed. */
  readonly parts?: readonly HTMLElement[];
  /** The author confirmed with the name typed, ends trimmed; an empty one is the proposed name. */
  readonly named: (name: string) => void;
  /** After the dialog closed, confirmed or not. */
  readonly closed: () => void;
}

/**
 * The dialog that names a new group, tribute, signal or place (the mockup's „Nowa grupa”, „Nazwij
 * punkt”): the proposed name selected for typing over, Enter or the primary button confirm, Esc and
 * „Anuluj” leave nothing made.
 */
export function openNameDialog(spec: NameDialogSpec): { close(): void } {
  const input = quietTextField(element('input', 'editor-slot-menu__input'));
  const dialog = openEditorDialog({
    title: spec.title,
    ...(spec.subtitle === undefined ? {} : { subtitle: spec.subtitle }),
    width: NARROW_WIDTH,
    scale: spec.scale,
    closeLabel: spec.closeLabel,
    closed: spec.closed,
    actions: {
      cancel: spec.cancel,
      primary: {
        label: spec.confirm,
        run: () => spec.named(input.value.trim() === '' ? spec.proposed : input.value.trim()),
      },
    },
  });
  const field = element('label', 'editor-name-dialog__field');
  const caption = element('span', '');
  write(caption, spec.label);
  input.type = 'text';
  input.maxLength = MAX_LABEL_CHARS;
  input.value = spec.proposed;
  field.append(caption, input);
  dialog.body.append(...(spec.parts ?? []), field);
  // The name is what the dialog asks for, so it takes the keyboard at once.
  input.focus();
  input.select();
  return { close: dialog.close };
}
