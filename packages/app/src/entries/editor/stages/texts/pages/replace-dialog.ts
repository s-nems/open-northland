import type { ConvertedLosses, ConvertedReplacement } from '@open-northland/editor/texts';
import { element, write } from '../../../../../hud/dom/parts/dom.js';
import type { EditorMessages } from '../../../../../i18n/editor/index.js';
import { formatMessage, messages, pluralForm } from '../../../../../i18n/index.js';
import { type EditorDialog, openEditorDialog } from '../../../shell/dialog.js';
import { shownMapText } from '../../../shell/map-text.js';

/** Design px of the dialog's width, an editor design value. */
const DIALOG_WIDTH = 480;
/** The order the dialog lists what goes in. */
const LOSSES: readonly (keyof ConvertedLosses)[] = [
  'views',
  'moves',
  'pictures',
  'recordings',
  'headings',
  'titleLines',
  'coloured',
  'centred',
  'justified',
  'right',
  'links',
];
/** The order the dialog names what stays in. */
const KEPT: readonly (keyof ConvertedReplacement['keeps'])[] = ['title', 'text', 'picture', 'recording'];

export interface PageReplaceDialogDeps {
  readonly words: EditorMessages['texts']['pages']['replaceDialog'];
  readonly label: string;
  readonly replacement: ConvertedReplacement;
  readonly localeTag: string;
  /** The interface scale of the editor's plane, which the dialog's own plane takes. */
  readonly scale: number;
  readonly confirm: () => void;
  readonly closed: () => void;
}

/** The dialog that asks before a converted page takes the editor's layout (UI.md "Tab „Odprawy”"):
 *  what of this page stays, naming nothing the page lacks, what it loses, each by its count, and that
 *  undo brings the page back. It opens on „Anuluj”, so Enter keeps the page. */
export function openPageReplaceDialog(deps: PageReplaceDialogDeps): EditorDialog {
  const { words } = deps;
  const { keeps, loses: losses } = deps.replacement;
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
      danger: true,
    },
  });
  const kept = KEPT.filter((part) => keeps[part]).map((part) => words.kept[part]);
  const stays = new Intl.ListFormat(deps.localeTag, { type: 'conjunction' }).format(kept);
  dialog.body.append(
    ...(kept.length === 0
      ? []
      : [paragraph(formatMessage(words.stays, { kept: stays }), 'editor-dialog__choice')]),
    paragraph(words.layout, 'editor-dialog__choice'),
    ...(lost.length === 0
      ? [paragraph(words.losesNothing, 'editor-dialog__choice')]
      : [paragraph(words.loses, 'editor-dialog__choice'), list]),
    paragraph(words.undo, 'editor-note'),
  );
  return dialog;
}
