import type { RuleId } from '@open-northland/data/map-format';
import {
  type DeletedLines,
  deleteRules,
  replaceInRules,
  type ScriptEdit,
  type ScriptIndex,
  shiftPlan,
} from '@open-northland/editor/rules';
import { bcp47Tag, formatMessage, messages, pluralForm } from '../../../../../i18n/index.js';
import { openDeleteDialog } from '../delete-dialog.js';
import { deletionOf } from '../deletion.js';
import type { FolderActionsDeps } from '../folders.js';
import { countText } from '../listing.js';
import type { RuleReading } from '../reading.js';
import { openReplaceDialog, type ReplaceKind } from '../replace-dialog.js';
import { openShiftDialog } from '../shift-dialog.js';
import type { RuleSelection } from './selection.js';

export interface RuleDialogsDeps
  extends Pick<
    FolderActionsDeps,
    'words' | 'script' | 'commit' | 'toast' | 'scale' | 'dialog' | 'focusList'
  > {
  readonly index: ScriptIndex;
  readonly reading: RuleReading;
  readonly commitBulk: (edit: ScriptEdit) => void;
  readonly selection: Pick<RuleSelection, 'drop'>;
}

export interface RuleDialogs {
  delete(ids: readonly RuleId[]): void;
  /** Swap what rules `ids` name of `kind` for another, or say they name nothing of it. */
  replace(kind: ReplaceKind, ids: readonly RuleId[]): void;
  /** Shift the times rules `ids` wait for; „Więcej” offers it only while they wait for one. */
  shift(ids: readonly RuleId[]): void;
}

export function createRuleDialogs(deps: RuleDialogsDeps): RuleDialogs {
  const { words, script, index, reading } = deps;
  const list = words.rules.list;
  const closed = (): void => deps.dialog(null);
  return {
    delete(ids) {
      if (ids.length === 0) return;
      deps.dialog(
        openDeleteDialog({
          words: list.delete,
          closeLabel: messages().hud.shell.close,
          scale: deps.scale(),
          deletion: deletionOf(script(), index, ids),
          title: reading.title,
          line: reading.namingLine,
          confirm: (lines: DeletedLines) => {
            deps.selection.drop(ids);
            deps.commit(deleteRules(script(), ids, lines));
            deps.focusList();
          },
          closed,
        }),
      );
    },
    replace(kind, ids) {
      const open = openReplaceDialog({
        words: words.rules,
        kind,
        script: script(),
        named: [...new Set(ids.flatMap((id) => index.namedBy(id)))],
        names: reading.names,
        context: reading.context,
        scale: deps.scale(),
        closeLabel: messages().hud.shell.close,
        count: (from, to) =>
          countText(list.bulk.willReplace, replaceInRules(script(), ids, from, to).replaced),
        replace(from, to) {
          const edit = replaceInRules(script(), ids, from, to);
          deps.commitBulk(edit);
          deps.toast(countText(list.bulk.replaced, edit.replaced));
        },
        closed,
      });
      deps.dialog(open);
      if (open === null) deps.toast(kind === 'seat' ? list.bulk.noSeats : list.bulk.noPlaces);
    },
    shift(ids) {
      const plan = shiftPlan(script(), ids);
      const { reach } = plan;
      if (reach === null) return;
      deps.dialog(
        openShiftDialog({
          words: words.rules,
          shell: words.shell,
          script: script(),
          ids,
          plan: { ...plan, reach },
          title: reading.title,
          scale: deps.scale(),
          closeLabel: messages().hud.shell.close,
          shift(edit, applied) {
            deps.commitBulk(edit);
            deps.toast(
              formatMessage(pluralForm(applied.moved, list.bulk.shifted, bcp47Tag()), {
                count: applied.moved,
                amount: applied.amount,
                way: applied.way,
              }),
            );
          },
          closed,
        }),
      );
    },
  };
}
