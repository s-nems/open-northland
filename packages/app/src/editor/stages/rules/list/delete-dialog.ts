import type { Seat } from '@open-northland/data';
import type { DeletedLines, Deletion, NamingLine } from '@open-northland/editor/rules';
import type { RuleId } from '@open-northland/map-format';
import { element, write } from '../../../../hud/dom/parts/dom.js';
import type { EditorMessages } from '../../../../i18n/editor/index.js';
import { bcp47Tag, countText, formatMessage, type PluralForms, pluralForm } from '../../../../i18n/index.js';
import { openEditorDialog } from '../../../controls/dialog.js';
import { noteLine } from '../../../controls/note.js';
import { cappedList } from './capped-list.js';

/** Design px of a deletion dialog's width, an editor design value. */
export const DELETE_DIALOG_WIDTH = 560;
/** Editor design value: the things and lines a deletion dialog names before it counts the rest. */
const DELETE_DIALOG_LISTED = 8;

export interface DeleteDialogDeps {
  readonly words: EditorMessages['rules']['list']['delete'];
  /** The interface scale of the editor's plane, which the dialog's own plane takes. */
  readonly scale: number;
  readonly deletion: Deletion;
  /** „#12 „Fala 2””. */
  readonly title: (rule: RuleId) => string;
  /** A naming line with its rule: „#7 „Fala 1”: włącz regułę „Fala 2””. */
  readonly line: (line: NamingLine) => string;
  /** „gracz 2 (czerwony)”. */
  readonly seat: (seat: Seat) => string;
  readonly confirm: (lines: DeletedLines) => void;
  /** After the dialog closed, confirmed or not. */
  readonly closed: () => void;
}

export interface DeleteDialog {
  close(): void;
}

/**
 * The dialog „Usuń” opens: the rules to delete and the lines of other rules that name them, which stay
 * with an empty field (blocking play until filled) or go with the rules, and the computer plans whose field
 * that names them stays empty. It opens on „Anuluj”, since the choice takes something away.
 */
export function openDeleteDialog(deps: DeleteDialogDeps): DeleteDialog {
  const { words, deletion } = deps;
  const tag = bcp47Tag();
  const rules = deletion.rules.length;
  const title = countText(words.title, rules, tag);
  const named = deletion.lines.length;
  const one = rules === 1;
  const subtitle =
    named === 0
      ? one
        ? words.unnamedOne
        : words.unnamedMany
      : countText(one ? words.namedOne : words.namedMany, named, tag);
  const listOf = <Item>(items: readonly Item[], text: (item: Item) => string): HTMLElement =>
    dialogList(items, text, words.andMore);
  const body: HTMLElement[] = [listOf(deletion.rules, deps.title)];
  if (named > 0) {
    const heading = element('h3', 'on-section');
    write(heading, words.lines);
    // Each choice says what it leaves: the rules that lose their last condition go with the lines.
    const titled = (forms: PluralForms, ids: readonly RuleId[]): string =>
      formatMessage(pluralForm(ids.length, forms, tag), {
        rules: ids.map(deps.title).join(words.listJoiner),
      });
    const lost = [
      ...(deletion.firesAtOnce.length > 0 ? [titled(words.firesAtOnce, deletion.firesAtOnce)] : []),
      ...(deletion.neverFires.length > 0 ? [titled(words.neverFires, deletion.neverFires)] : []),
    ];
    const removed = lost.length > 0 ? lost.join(words.consequences) : words.removeOnly;
    body.push(
      heading,
      listOf(deletion.lines, deps.line),
      noteLine(words.keep, 'editor-dialog__choice'),
      noteLine(formatMessage(words.remove, { what: removed }), 'editor-dialog__choice'),
    );
  }
  if (deletion.plans.length > 0) {
    const seats = deletion.plans.map((seat) => deps.seat(seat)).join(words.listJoiner);
    body.push(noteLine(formatMessage(one ? words.planOne : words.planMany, { seats })));
  }
  body.push(noteLine(words.undo));

  // Without naming lines both choices delete alike.
  const choose = (lines: DeletedLines) => () => deps.confirm(lines);
  const dialog = openEditorDialog({
    title,
    subtitle,
    width: DELETE_DIALOG_WIDTH,
    scale: deps.scale,
    closed: deps.closed,
    actions: {
      cancel: words.cancel,
      choices: named > 0 ? [{ label: countText(words.keepLines, rules, tag), run: choose('clear') }] : [],
      primary: {
        label: countText(named === 0 ? words.delete : words.deleteWithLines, rules, tag),
        run: choose('remove'),
      },
      startOn: 'cancel',
      danger: true,
    },
  });
  dialog.body.append(...body);
  return { close: dialog.close };
}

/** The things or lines a deletion dialog names, one per line, the first {@link DELETE_DIALOG_LISTED} of
 *  them and then `andMore` counting the rest. */
export function dialogList<Item>(
  items: readonly Item[],
  text: (item: Item) => string,
  andMore: string,
): HTMLElement {
  const entry = (item: Item): HTMLElement => {
    const line = element('li', '');
    write(line, text(item));
    return line;
  };
  return cappedList('editor-dialog__list', items, entry, DELETE_DIALOG_LISTED, (count) =>
    formatMessage(andMore, { count }),
  );
}
