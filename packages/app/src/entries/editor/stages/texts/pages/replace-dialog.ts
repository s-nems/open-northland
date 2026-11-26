import type { ConvertedLosses } from '@open-northland/editor/texts';
import { element, write } from '../../../../../hud/dom/parts/dom.js';
import type { EditorMessages } from '../../../../../i18n/editor/index.js';
import { formatMessage, messages, pluralForm } from '../../../../../i18n/index.js';
import { type EditorDialog, openEditorDialog } from '../../../shell/dialog.js';
import { shownMapText } from '../../../shell/map-text.js';

/** Design px of the dialog's width, an editor design value. */
const DIALOG_WIDTH = 480;
/** The order the dialog lists what goes in. */
const LOSSES = ['views', 'pictures', 'recordings', 'coloured', 'aligned', 'links'] as const;

export interface PageReplaceDialogDeps {
  readonly words: EditorMessages['texts']['pages']['replaceDialog'];
  readonly label: string;
  readonly losses: ConvertedLosses;
  readonly localeTag: string;
  /** The interface scale of the editor's plane, which the dialog's own plane takes. */
  readonly scale: number;
  readonly confirm: () => void;
  readonly closed: () => void;
}

/** The dialog that asks before a converted page takes the editor's layout (UI.md "Tab „Odprawy”"):
 *  what stays, what this page loses, each by its count, and that undo brings the page back. It opens
 *  on „Anuluj”, so Enter keeps the page. */
export function openPageReplaceDialog(deps: PageReplaceDialogDeps): EditorDialog {
  const { words, losses } = deps;
  const paragraph = (text: string, className: string): HTMLElement => {
    const node = element('p', className);
    write(node, text);
    return node;
  };
  const lost = LOSSES.filter((loss) => losses[loss] > 0).map((loss) => {
    const item = element('li', '');
    const count = losses[loss];
    write(item, formatMessage(pluralForm(count, words.losses[loss], deps.localeTag), { count }));
    return item;
  });
  const list = element('ul', 'editor-dialog__list');
  list.append(...lost);
  const dialog = openEditorDialog({
    title: formatMessage(words.title, { label: shownMapText(deps.label) }),
    width: DIALOG_WIDTH,
    closeLabel: messages().hud.shell.close,
    scale: deps.scale,
    closed: deps.closed,
    actions: {
      cancel: words.cancel,
      primary: { label: words.confirm, run: deps.confirm },
      startOn: 'cancel',
    },
  });
  dialog.body.append(
    paragraph(words.stays, 'editor-dialog__choice'),
    ...(lost.length === 0
      ? [paragraph(words.losesNothing, 'editor-dialog__choice')]
      : [paragraph(words.loses, 'editor-dialog__choice'), list]),
    paragraph(words.undo, 'editor-note'),
  );
  return dialog;
}
