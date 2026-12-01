import type { FolderId, RuleId, ScriptDocument } from '@open-northland/data/map-format';
import type { EditorDocument } from '@open-northland/editor/model';
import {
  type EditorScriptEdit,
  removeFolder,
  type ScriptEdit,
  setFolderLabel,
} from '@open-northland/editor/rules';
import type { EditorMessages } from '../../../../i18n/editor/index.js';
import { bcp47Tag, formatMessage, messages, pluralForm } from '../../../../i18n/index.js';
import { openEditorDialog } from '../../shell/dialog.js';
import { DELETE_DIALOG_WIDTH } from './delete-dialog.js';
import { noteLine } from './listing.js';

export interface FolderActionsDeps {
  readonly words: EditorMessages;
  readonly script: () => ScriptDocument;
  readonly editor: () => EditorDocument;
  readonly commit: (edit: ScriptEdit) => void;
  /** Commit an edit of the script that changes the editor's document too, as one undo step. */
  readonly commitEditor: (edit: EditorScriptEdit) => void;
  readonly toast: (text: string) => void;
  /** The interface scale of the editor's plane, which a dialog's own plane takes. */
  readonly scale: () => number;
  /** How the list names a folder of `label`, the `at`-th. */
  readonly folderName: (label: string | undefined, at: number) => string;
  /** The dialog the actions opened, while it is open; null once it closed. */
  readonly dialog: (open: { close(): void } | null) => void;
  /** Hand the keyboard back to the rule list. */
  readonly focusList: () => void;
}

/** What the author does with the folders of the rule list. */
export interface FolderActions {
  /** Name folder `id` as typed in its heading, none for an empty name; null leaves it be. */
  rename(id: FolderId, typed: string | null): void;
  /** Remove folder `id`, through a dialog while it holds rules. */
  remove(id: FolderId): void;
  /** Say the numbers rules `ids` took when moved to folder `id`, where they changed, after the move. */
  moved(ids: readonly RuleId[], before: readonly number[]): void;
  /** The numbers the author sees of rules `ids`, in run order. */
  numbers(ids: readonly RuleId[]): number[];
}

/**
 * The folder actions of the rule list: a name typed
 * in a heading, a folder removed with its rules joined to the folder beside it, which no number
 * changes, and the numbers rules take when they move to another folder.
 */
export function createFolderActions(deps: FolderActionsDeps): FolderActions {
  const said = deps.words.rules.list.folder;
  const { values } = deps.words.rules.vocabulary;
  const quoted = (text: string): string => formatMessage(values.quoted, { text });
  const nameOf = (id: FolderId): string => {
    const at = deps.script().folders.findIndex((folder) => folder.id === id);
    return quoted(deps.folderName(deps.script().folders[at]?.label, at));
  };
  const numbers = (ids: readonly RuleId[]): number[] => {
    const wanted: ReadonlySet<RuleId> = new Set(ids);
    return deps
      .script()
      .folders.flatMap((folder) => folder.rules)
      .flatMap((rule, run) => (wanted.has(rule.id) ? [run + 1] : []));
  };
  const removeNow = (id: FolderId, name: string): void => {
    deps.commitEditor(removeFolder(deps.editor(), deps.script(), id));
    deps.toast(formatMessage(said.removed, { name }));
    deps.focusList();
  };

  return {
    rename(id, typed) {
      if (typed === null) return;
      const name = typed.trim();
      const at = deps.script().folders.findIndex((folder) => folder.id === id);
      const folder = deps.script().folders[at];
      // A name typed as the list already shows it changes nothing.
      if (folder === undefined || name === deps.folderName(folder.label, at)) return;
      deps.commit(setFolderLabel(deps.script(), id, name === '' ? undefined : name));
    },
    remove(id) {
      const { folders } = deps.script();
      const at = folders.findIndex((folder) => folder.id === id);
      const folder = folders[at];
      const into = folders[at > 0 ? at - 1 : at + 1];
      if (folder === undefined || into === undefined) return;
      const name = nameOf(id);
      if (folder.rules.length === 0) {
        removeNow(id, name);
        return;
      }
      const count = folder.rules.length;
      const dialog = openEditorDialog({
        title: formatMessage(said.removeTitle, { name }),
        width: DELETE_DIALOG_WIDTH,
        scale: deps.scale(),
        closeLabel: messages().hud.shell.close,
        closed: () => deps.dialog(null),
        actions: {
          cancel: deps.words.rules.things.deleting.cancel,
          primary: { label: said.removeConfirm, run: () => removeNow(id, name) },
        },
      });
      dialog.body.append(
        noteLine(
          formatMessage(pluralForm(count, said.removeText, bcp47Tag()), { count, into: nameOf(into.id) }),
        ),
        noteLine(deps.words.rules.list.delete.undo),
      );
      deps.dialog(dialog);
    },
    moved(ids, before) {
      const now = numbers(ids);
      const [first] = now;
      const last = now.at(-1);
      if (first === undefined || last === undefined || now.every((number, at) => number === before[at]))
        return;
      const at = deps.script().folders.findIndex((folder) => folder.rules.some((rule) => rule.id === ids[0]));
      const folder = deps.script().folders[at];
      const shown = first === last ? `#${first}` : formatMessage(said.numberRange, { first, last });
      deps.toast(
        formatMessage(pluralForm(now.length, said.moved, bcp47Tag()), {
          count: now.length,
          folder: quoted(deps.folderName(folder?.label, at)),
          numbers: shown,
        }),
      );
    },
    numbers,
  };
}
