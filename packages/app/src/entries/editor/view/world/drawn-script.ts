import { computerReferences, type ScriptDocument } from '@open-northland/data/map-format';
import { hasEmptyField } from '@open-northland/editor/rules';

type ComputerSeat = ScriptDocument['computer'][number];

/** A computer seat without what names an emptied place or condition: its soldiers' post, and each
 *  condition row and task holding one. */
function filledPlan(seat: ComputerSeat): ComputerSeat {
  const empty = computerReferences(seat).filter((reference) => reference.value === null);
  if (empty.length === 0) return seat;
  const rows = (list: string) =>
    new Set(empty.flatMap(({ path: [at, row] }) => (at === list && typeof row === 'number' ? [row] : [])));
  const [conditions, tasks] = [rows('conditions'), rows('tasks')];
  const { defaultPosition, ...rest } = seat;
  return {
    ...(defaultPosition === null ? rest : seat),
    conditions: seat.conditions.filter((_, at) => !conditions.has(at)),
    tasks: seat.tasks.filter((_, at) => !tasks.has(at)),
  };
}

/**
 * `script` as the editor's world draws it, which never plays: a rule with an empty field skipped, as a
 * skipped rule lowers, and a computer plan's emptied fields left out, so a map the game would refuse
 * until they are filled in still shows its units. The very script when it holds no empty field.
 */
export function drawnScript(script: ScriptDocument): ScriptDocument {
  const unfilled = (rule: ScriptDocument['folders'][number]['rules'][number]) =>
    rule.skip !== true && hasEmptyField(rule);
  const folders = script.folders.map((folder) =>
    folder.rules.some(unfilled)
      ? {
          ...folder,
          rules: folder.rules.map((rule) => (unfilled(rule) ? { ...rule, skip: true as const } : rule)),
        }
      : folder,
  );
  const computer = script.computer.map(filledPlan);
  const same =
    folders.every((folder, at) => folder === script.folders[at]) &&
    computer.every((seat, at) => seat === script.computer[at]);
  return same ? script : { ...script, folders, computer };
}
