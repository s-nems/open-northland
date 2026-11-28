import { computerReferences, type ResultLine, type ScriptDocument } from '@open-northland/data/map-format';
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

/** The actions that light the scene of the world they lower into: a whole-map tint write and a weather,
 *  which darkens a scripted tint. A kept line may be either. */
const LIGHT_ACTIONS: ReadonlySet<ResultLine['op']> = new Set([
  'SetVertexColor',
  'SetVertexColorOnLand',
  'SetWeather',
  'raw',
]);

/** The actions of the rules the world of `script` lowers that light its scene, in run order. */
function lightActions(script: ScriptDocument): readonly ResultLine[] {
  return drawnScript(script).folders.flatMap((folder) =>
    folder.rules.flatMap((rule) =>
      rule.skip === true ? [] : rule.actions.filter((line) => LIGHT_ACTIONS.has(line.op)),
    ),
  );
}

/**
 * Whether the editor's world of `b` draws as the world of `a`: every part of the script but its rules
 * the same, and of the rules the world lowers the same actions lighting the scene. The world never runs
 * a rule, so a rule's name, conditions and other actions change nothing it draws.
 */
export function drawsSameWorld(a: ScriptDocument, b: ScriptDocument): boolean {
  const before: ReadonlyMap<string, unknown> = new Map(Object.entries(a));
  const after: ReadonlyMap<string, unknown> = new Map(Object.entries(b));
  for (const key of new Set([...before.keys(), ...after.keys()]))
    if (key !== 'folders' && before.get(key) !== after.get(key)) return false;
  if (a.folders === b.folders) return true;
  const [lit, relit] = [lightActions(a), lightActions(b)];
  return lit.length === relit.length && lit.every((line, at) => line === relit[at]);
}
