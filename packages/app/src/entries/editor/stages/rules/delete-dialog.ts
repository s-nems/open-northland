import type { RuleId } from '@open-northland/data/map-format';
import type { DeletedLines } from '@open-northland/editor/rules';
import { element, write } from '../../../../hud/dom/parts/dom.js';
import type { EditorMessages } from '../../../../i18n/editor/index.js';
import { bcp47Tag, formatMessage, type PluralForms, pluralForm } from '../../../../i18n/index.js';
import { openEditorDialog } from '../../shell/dialog.js';
import type { Deletion, NamingLine } from './deletion.js';
import { cappedList, noteLine } from './listing.js';

/** Design px of a deletion dialog's width, an editor design value. */
export const DELETE_DIALOG_WIDTH = 560;
/** Editor design value: the things and lines a deletion dialog names before it counts the rest. */
export const DELETE_DIALOG_LISTED = 8;

export interface DeleteDialogDeps {
  readonly words: EditorMessages['rules']['list']['delete'];
  readonly closeLabel: string;
  /** The interface scale of the editor's plane, which the dialog's own plane takes. */
  readonly scale: number;
  readonly deletion: Deletion;
  /** „#12 „Fala 2””. */
  readonly title: (rule: RuleId) => string;
  /** A naming line with its rule: „#7 „Fala 1”: włącz regułę „Fala 2””. */
  readonly line: (line: NamingLine) => string;
  readonly confirm: (lines: DeletedLines) => void;
  /** After the dialog closed, confirmed or not. */
  readonly closed: () => void;
}

export interface DeleteDialog {
  close(): void;
}

/**
 * The dialog „Usuń” opens (UI.md "Rule list" and "Opened rule"): the rules to delete and every line of
 * another rule that names one of them. Those lines can stay with their rule field empty, which blocks
 * play until the author fills it, or go with the rules; the dialog says what each choice leaves, the
 * rules the second one leaves without a condition among it. Enter confirms the primary choice and Esc
 * cancels.
 */
export function openDeleteDialog(deps: DeleteDialogDeps): DeleteDialog {
  const { words, deletion } = deps;
  const tag = bcp47Tag();
  const counted = (forms: PluralForms, count: number): string =>
    formatMessage(pluralForm(count, forms, tag), { count });
  const rules = deletion.rules.length;
  const title = counted(words.title, rules);
  const named = deletion.lines.length;
  const one = rules === 1;
  const subtitle =
    named === 0
      ? one
        ? words.unnamedOne
        : words.unnamedMany
      : counted(one ? words.namedOne : words.namedMany, named);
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
  body.push(noteLine(words.undo));

  // Without naming lines both choices delete alike.
  const choose = (lines: DeletedLines) => () => deps.confirm(lines);
  const dialog = openEditorDialog({
    title,
    subtitle,
    width: DELETE_DIALOG_WIDTH,
    scale: deps.scale,
    closeLabel: deps.closeLabel,
    closed: deps.closed,
    actions: {
      cancel: words.cancel,
      choices: named > 0 ? [{ label: counted(words.keepLines, rules), run: choose('clear') }] : [],
      primary: {
        label: counted(named === 0 ? words.delete : words.deleteWithLines, rules),
        run: choose('remove'),
      },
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
