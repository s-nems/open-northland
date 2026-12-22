import type { MapModel } from '@open-northland/editor/model';
import type { LanguageRemoval } from '@open-northland/editor/texts';
import { countText, formatMessage } from '@open-northland/i18n';
import { type EditorDialog, openEditorDialog } from '../../../controls/dialog.js';
import { noteLine } from '../../../controls/note.js';
import type { EditorMessages } from '../../../i18n/index.js';

/** Design px of the dialog's width, an editor design value. */
const DIALOG_WIDTH = 480;

export interface RemovalDialogDeps {
  readonly words: EditorMessages['texts']['languages']['dialog'];
  /** The language's name. */
  readonly language: string;
  readonly removal: LanguageRemoval;
  readonly localeTag: string;
  readonly model: MapModel;
  /** The interface scale of the editor's plane, which the dialog's own plane takes. */
  readonly scale: number;
  readonly confirm: () => void;
  readonly closed: () => void;
}

/** The dialog that asks before a language with texts goes: how many translated
 *  texts and converted briefing pages lose it, how many recordings no page plays any more, and that
 *  undo brings them back. It opens on „Anuluj”, so Enter keeps the language. */
export function openRemovalDialog(deps: RemovalDialogDeps): EditorDialog {
  const { words, removal } = deps;
  const counts = [
    [words.texts, removal.texts],
    [words.pages, removal.pages],
    [words.voices, removal.voices],
  ] as const;
  const body = counts.flatMap(([forms, count]) =>
    count > 0 ? [noteLine(countText(forms, count, deps.localeTag), 'editor-dialog__choice')] : [],
  );
  body.push(noteLine(words.undo));
  const dialog = openEditorDialog({
    title: formatMessage(words.title, { language: deps.language }),
    width: DIALOG_WIDTH,
    scale: deps.scale,
    about: deps.model,
    closed: deps.closed,
    actions: {
      cancel: words.cancel,
      primary: { label: words.confirm, run: deps.confirm },
      startOn: 'cancel',
      danger: true,
    },
  });
  dialog.body.append(...body);
  return dialog;
}
