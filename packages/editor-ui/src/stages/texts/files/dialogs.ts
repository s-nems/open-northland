import type { MapModel } from '@open-northland/editor/model';
import { formatMessage } from '@open-northland/i18n';
import { element } from '@open-northland/ui/parts/dom';
import { type EditorDialog, openEditorDialog } from '../../../controls/dialog.js';
import { noteLine } from '../../../controls/note.js';
import type { EditorMessages } from '../../../i18n/index.js';

/** Design px of the dialogs' widths, editor design values. */
const REMOVE_WIDTH = 480;
const PREVIEW_WIDTH = 720;

type FilesWords = EditorMessages['texts']['files'];

/** The dialog that asks before a file some place uses goes: which places
 *  lose it, and that undo brings it back. It opens on „Anuluj”, so Enter keeps the file. */
export function openFileDialog(deps: {
  readonly words: FilesWords['removeDialog'];
  readonly name: string;
  /** The places that use the file, joined. */
  readonly uses: string;
  readonly model: MapModel;
  readonly scale: number;
  readonly confirm: () => void;
  readonly closed: () => void;
}): EditorDialog {
  const { words } = deps;
  const dialog = openEditorDialog({
    title: formatMessage(words.title, { name: deps.name }),
    width: REMOVE_WIDTH,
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
  dialog.body.append(
    noteLine(formatMessage(words.body, { uses: deps.uses }), 'editor-dialog__choice'),
    noteLine(words.undo),
  );
  return dialog;
}

/** A picture of the map at its own size within the dialog, its sides and size under it. */
export function openPicturePreview(deps: {
  readonly words: FilesWords;
  readonly name: string;
  readonly url: string;
  /** Its sides and size, in words. */
  readonly line: string;
  readonly scale: number;
  readonly closed: () => void;
}): EditorDialog {
  const dialog = openEditorDialog({
    title: deps.name,
    width: PREVIEW_WIDTH,
    closeLabel: deps.words.previewClose,
    scale: deps.scale,
    closed: deps.closed,
  });
  const picture = element('img', 'editor-files__preview');
  picture.src = deps.url;
  picture.alt = deps.name;
  dialog.body.append(picture, noteLine(deps.line));
  return dialog;
}
