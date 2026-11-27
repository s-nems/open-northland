import type { EditorMessages } from '../../../../../i18n/editor/index.js';
import { formatMessage, type PluralForms, pluralForm } from '../../../../../i18n/index.js';
import { openEditorDialog } from '../../../shell/dialog.js';
import { DELETE_DIALOG_WIDTH, dialogList } from '../delete-dialog.js';
import type { NamingLine } from '../deletion.js';
import { noteLine } from '../listing.js';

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
  /** „Używa go {count} linia reguł.”, in the gender of the thing. */
  readonly counted: PluralForms;
  /** „#7 „Fala 1”: …”. */
  readonly line: (line: NamingLine) => string;
  /** What else the deletion leaves as it is, each a line: the computers that wait for a signal. */
  readonly notes: readonly string[];
  readonly deleted: () => void;
  readonly closed: () => void;
}

/**
 * The dialog „Usuń” of a place, a group, a tribute or a signal opens while something names it (UI.md
 * "Points, areas, groups, recipes": a dialog lists the users): the lines that keep an empty field, which
 * blocks play until filled, and what else stays as it is. It opens on „Anuluj”, since the choice takes
 * something away.
 */
export function openThingDeleteDialog(deps: ThingDeleteDeps): { close(): void } {
  const { words } = deps;
  const own = words.things.deleting;
  const body: HTMLElement[] = [];
  if (deps.lines.length > 0)
    body.push(dialogList(deps.lines, deps.line, words.list.delete.andMore), noteLine(own.keep));
  body.push(...deps.notes.map((note) => noteLine(note)), noteLine(words.list.delete.undo));
  const count = deps.lines.length;
  const dialog = openEditorDialog({
    title: deps.title,
    ...(count === 0
      ? {}
      : { subtitle: formatMessage(pluralForm(count, deps.counted, deps.localeTag), { count }) }),
    width: DELETE_DIALOG_WIDTH,
    scale: deps.scale,
    closeLabel: deps.closeLabel,
    closed: deps.closed,
    actions: {
      cancel: own.cancel,
      primary: { label: deps.confirm, run: deps.deleted },
      startOn: 'cancel',
      danger: true,
    },
  });
  dialog.body.append(...body);
  return { close: dialog.close };
}
