import type { RuleId } from '@open-northland/data/map-format';
import type { DeletedLines } from '@open-northland/editor/rules';
import { button, element, write } from '../../../../hud/dom/parts/dom.js';
import type { EditorMessages } from '../../../../i18n/editor/index.js';
import { bcp47Tag, formatMessage, type PluralForms, pluralForm } from '../../../../i18n/index.js';
import { openEditorDialog } from '../../shell/dialog.js';
import type { Deletion, NamingLine } from './deletion.js';

/** Design px of the dialog's width, an editor design value. */
const DIALOG_WIDTH = 560;
/** Editor design value: the rules and lines the dialog names before it counts the rest. */
const LISTED = 8;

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
  const dialog = openEditorDialog({
    title,
    subtitle,
    width: DIALOG_WIDTH,
    scale: deps.scale,
    closeLabel: deps.closeLabel,
    closed: deps.closed,
  });

  const listOf = <Item>(items: readonly Item[], text: (item: Item) => string): HTMLElement => {
    const list = element('ul', 'editor-dialog__list');
    for (const item of items.slice(0, LISTED)) {
      const entry = element('li', '');
      write(entry, text(item));
      list.append(entry);
    }
    if (items.length > LISTED) {
      const rest = element('li', 'editor-note');
      write(rest, formatMessage(words.andMore, { count: items.length - LISTED }));
      list.append(rest);
    }
    return list;
  };
  const note = (text: string, className = 'editor-note'): HTMLElement => {
    const paragraph = element('p', className);
    write(paragraph, text);
    return paragraph;
  };
  dialog.body.append(listOf(deletion.rules, deps.title));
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
    dialog.body.append(
      heading,
      listOf(deletion.lines, deps.line),
      note(words.keep, 'editor-dialog__choice'),
      note(formatMessage(words.remove, { what: removed }), 'editor-dialog__choice'),
    );
  }
  dialog.body.append(note(words.undo));

  const foot = element('div', 'editor-dialog__foot');
  const cancel = button('on-button');
  write(cancel, words.cancel);
  cancel.addEventListener('click', () => dialog.close());
  const choice = (label: string, lines: DeletedLines, primary: boolean): HTMLButtonElement => {
    const action = button(primary ? 'on-button on-button--primary' : 'on-button');
    write(action, label);
    action.addEventListener('click', () => {
      dialog.close();
      deps.confirm(lines);
    });
    return action;
  };
  // Without naming lines both choices delete alike.
  const primary = choice(counted(named === 0 ? words.delete : words.deleteWithLines, rules), 'remove', true);
  foot.append(cancel);
  if (named > 0) foot.append(choice(counted(words.keepLines, rules), 'clear', false));
  foot.append(primary);
  dialog.body.append(foot);

  dialog.element.addEventListener('keydown', (event) => {
    if (event.key !== 'Enter' || (event.target instanceof Element && event.target.closest('button') !== null))
      return;
    event.preventDefault();
    primary.click();
  });
  return { close: dialog.close };
}
