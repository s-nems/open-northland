import type { RuleId } from '@open-northland/data/map-format';
import type { DeletedLines } from '@open-northland/editor/rules';
import { button, element, setTip, write } from '../../../../hud/dom/parts/dom.js';
import { createHudPlane } from '../../../../hud/dom/root.js';
import { createHudWindow } from '../../../../hud/dom/window.js';
import type { EditorMessages } from '../../../../i18n/editor/index.js';
import { bcp47Tag, formatMessage, type PluralForms, pluralForm } from '../../../../i18n/index.js';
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
 * play until the author fills it, or go with the rules; the dialog says which rules the second choice
 * leaves without a condition. Modal: it keeps the keyboard inside, Enter confirms the primary choice
 * and Esc cancels.
 */
export function openDeleteDialog(deps: DeleteDialogDeps): DeleteDialog {
  const { words, deletion } = deps;
  const tag = bcp47Tag();
  const counted = (forms: PluralForms, count: number): string =>
    formatMessage(pluralForm(count, forms, tag), { count });
  const rules = deletion.rules.length;
  const dialog = document.createElement('dialog');
  dialog.className = 'editor-dialog';
  const plane = createHudPlane(deps.scale);
  plane.element.classList.add('editor');
  dialog.append(plane.element);
  const title = counted(words.title, rules);
  dialog.setAttribute('aria-label', title);
  const named = deletion.lines.length;
  const window = createHudWindow(plane.element, {
    title,
    subtitle: named === 0 ? words.unnamed : counted(words.named, named),
    closeLabel: deps.closeLabel,
    width: DIALOG_WIDTH,
    compact: true,
  });
  window.element.classList.add('editor-dialog__window');
  window.element.tabIndex = -1;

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
  const note = (text: string): HTMLElement => {
    const paragraph = element('p', 'editor-note');
    write(paragraph, text);
    return paragraph;
  };
  window.body.append(listOf(deletion.rules, deps.title));
  if (named > 0) {
    const heading = element('h3', 'on-section');
    write(heading, words.lines);
    window.body.append(heading, listOf(deletion.lines, deps.line), note(words.choice));
    const titles = (ids: readonly RuleId[]) => ids.map(deps.title).join(words.listJoiner);
    if (deletion.firesAtOnce.length > 0)
      window.body.append(note(formatMessage(words.firesAtOnce, { rules: titles(deletion.firesAtOnce) })));
    if (deletion.neverFires.length > 0)
      window.body.append(note(formatMessage(words.neverFires, { rules: titles(deletion.neverFires) })));
  }
  window.body.append(note(words.undo));

  const foot = element('div', 'editor-dialog__foot');
  const cancel = button('on-button');
  write(cancel, words.cancel);
  cancel.addEventListener('click', () => close());
  const choice = (label: string, lines: DeletedLines, primary: boolean, tip = ''): HTMLButtonElement => {
    const action = button(primary ? 'on-button on-button--primary' : 'on-button');
    write(action, label);
    setTip(action, tip);
    action.addEventListener('click', () => {
      close();
      deps.confirm(lines);
    });
    return action;
  };
  // Without naming lines both choices delete alike.
  const primary = choice(counted(named === 0 ? words.delete : words.deleteWithLines, rules), 'remove', true);
  foot.append(cancel);
  if (named > 0) foot.append(choice(counted(words.keepLines, rules), 'clear', false, words.keepLinesTip));
  foot.append(primary);
  window.body.append(foot);

  let open = true;
  function close(): void {
    if (!open) return;
    open = false;
    dialog.close();
  }
  dialog.addEventListener('close', () => {
    open = false;
    dialog.remove();
    deps.closed();
  });
  window.onDismiss(close);
  dialog.addEventListener('keydown', (event) => {
    if (event.key !== 'Enter' || (event.target instanceof Element && event.target.closest('button') !== null))
      return;
    event.preventDefault();
    primary.click();
  });
  document.body.append(dialog);
  window.open();
  dialog.showModal();
  // On the window itself, so Enter confirms and no choice is pressed by accident.
  window.element.focus();
  return { close };
}
