import { element, write } from '../../../../../hud/dom/parts/dom.js';
import type { EditorMessages } from '../../../../../i18n/editor/index.js';
import { formatMessage, pluralForm } from '../../../../../i18n/index.js';
import { openEditorDialog } from '../../../shell/dialog.js';
import type { NamingLine } from '../deletion.js';

/** Design px of the dialog's width, as the rule's own delete dialog. */
const DIALOG_WIDTH = 560;
/** Editor design value: the lines the dialog names before it counts the rest. */
const LISTED = 8;

export interface ThingDeleteDeps {
  readonly words: EditorMessages['rules'];
  readonly localeTag: string;
  readonly closeLabel: string;
  readonly scale: number;
  /** „Usunąć trybut „Okup”?” */
  readonly title: string;
  readonly confirm: string;
  /** The lines of the rules that name the thing, which keep an empty field. */
  readonly lines: readonly NamingLine[];
  /** „#7 „Fala 1”: …”. */
  readonly line: (line: NamingLine) => string;
  /** A signal's slot whose waiting computers stay as they are; null for a tribute or none waiting. */
  readonly waits: number | null;
  readonly deleted: () => void;
  readonly closed: () => void;
}

/**
 * The dialog „Usuń” of a tribute or a signal opens while something names it (UI.md "Points, areas,
 * groups, recipes": a dialog lists the users): the lines that keep an empty field, which blocks play
 * until filled, and the computers that keep waiting for a signal no rule sends any more. It opens on
 * „Anuluj”, since the choice takes something away.
 */
export function openThingDeleteDialog(deps: ThingDeleteDeps): { close(): void } {
  const { words } = deps;
  const own = words.signals.deleting;
  const note = (text: string): HTMLElement => {
    const paragraph = element('p', 'editor-note');
    write(paragraph, text);
    return paragraph;
  };
  const body: HTMLElement[] = [];
  if (deps.lines.length > 0) {
    const list = element('ul', 'editor-dialog__list');
    for (const line of deps.lines.slice(0, LISTED)) {
      const entry = element('li', '');
      write(entry, deps.line(line));
      list.append(entry);
    }
    if (deps.lines.length > LISTED) {
      const rest = element('li', 'editor-note');
      write(rest, formatMessage(words.list.delete.andMore, { count: deps.lines.length - LISTED }));
      list.append(rest);
    }
    body.push(list, note(own.keep));
  }
  if (deps.waits !== null) body.push(note(formatMessage(own.waits, { slot: deps.waits })));
  body.push(note(words.list.delete.undo));
  const count = deps.lines.length;
  const dialog = openEditorDialog({
    title: deps.title,
    ...(count === 0
      ? {}
      : { subtitle: formatMessage(pluralForm(count, own.lines, deps.localeTag), { count }) }),
    width: DIALOG_WIDTH,
    scale: deps.scale,
    closeLabel: deps.closeLabel,
    closed: deps.closed,
    actions: { cancel: own.cancel, primary: { label: deps.confirm, run: deps.deleted }, startOn: 'cancel' },
  });
  dialog.body.append(...body);
  return { close: dialog.close };
}
