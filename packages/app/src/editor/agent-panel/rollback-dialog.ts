import type { EditorMessages } from '../../i18n/editor/index.js';
import type { AnchorSteps } from '../agent/anchor.js';
import { type EditorDialog, openEditorDialog } from '../controls/dialog.js';
import { noteLine } from '../controls/note.js';
import { rollbackQuestion } from './activity-view.js';

/** Design px of the dialog's width, an editor design value. */
const DIALOG_WIDTH = 480;

export interface RollbackDialogDeps {
  readonly words: EditorMessages['agent']['activity']['rollback'];
  readonly steps: AnchorSteps;
  readonly tag: string;
  /** The interface scale of the editor's plane, which the dialog's own plane takes. */
  readonly scale: number;
  readonly confirm: () => void;
  readonly closed: () => void;
}

/** The question before every step since the anchor is undone. It takes the player's own steps too, so
 *  it asks in danger red and opens on „Anuluj”. */
export function openRollbackDialog(deps: RollbackDialogDeps): EditorDialog {
  const { words } = deps;
  const question = rollbackQuestion(deps.steps, words, deps.tag);
  const dialog = openEditorDialog({
    title: question.title,
    width: DIALOG_WIDTH,
    scale: deps.scale,
    closed: deps.closed,
    actions: {
      cancel: words.cancel,
      primary: { label: words.confirm, run: deps.confirm },
      startOn: 'cancel',
      danger: true,
    },
  });
  dialog.body.append(
    ...question.counts.map((line) => noteLine(line, 'editor-note editor-agent__count')),
    ...question.notes.map((line) => noteLine(line)),
  );
  return dialog;
}
