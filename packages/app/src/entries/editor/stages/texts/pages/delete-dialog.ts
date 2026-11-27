import { element, write } from '../../../../../hud/dom/parts/dom.js';
import type { EditorMessages } from '../../../../../i18n/editor/index.js';
import { formatMessage, messages, pluralForm } from '../../../../../i18n/index.js';
import { type EditorDialog, openEditorDialog } from '../../../shell/dialog.js';
import { shownMapText } from '../../../shell/map-text.js';

/** Design px of the dialog's width, an editor design value. */
const DIALOG_WIDTH = 480;

export interface PageDeleteDialogDeps {
  readonly words: EditorMessages['texts']['pages']['dialog'];
  readonly label: string;
  /** The rules that show the page, as the list names them. */
  readonly rules: readonly string[];
  readonly localeTag: string;
  /** The interface scale of the editor's plane, which the dialog's own plane takes. */
  readonly scale: number;
  readonly confirm: () => void;
  readonly closed: () => void;
}

/** The dialog that asks before a page that rules show goes (UI.md "Tab „Odprawy”"): those rules, that
 *  their fields stay empty for Sprawdzenie to list, and that undo brings everything back. It opens on
 *  „Anuluj”, so Enter keeps the page. */
export function openPageDeleteDialog(deps: PageDeleteDialogDeps): EditorDialog {
  const { words } = deps;
  const rules = element('ul', 'editor-dialog__list');
  rules.append(
    ...deps.rules.map((rule) => {
      const item = element('li', 'editor-maptext');
      write(item, rule);
      return item;
    }),
  );
  const note = element('p', 'editor-note');
  write(note, words.note);
  const count = deps.rules.length;
  const dialog = openEditorDialog({
    title: formatMessage(words.title, { label: shownMapText(deps.label) }),
    subtitle: formatMessage(pluralForm(count, words.shownBy, deps.localeTag), { count }),
    width: DIALOG_WIDTH,
    closeLabel: messages().hud.shell.close,
    scale: deps.scale,
    closed: deps.closed,
    actions: {
      cancel: words.cancel,
      primary: { label: words.confirm, run: deps.confirm },
      startOn: 'cancel',
      danger: true,
    },
  });
  dialog.body.append(rules, note);
  return dialog;
}
