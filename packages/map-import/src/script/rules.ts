import { decodeOriginalGoal, decodeOriginalResult, type MapMission } from '@open-northland/data';
import {
  type ActionLine,
  type ConditionLine,
  type Folder,
  type FolderId,
  GOAL_FIELDS,
  GOAL_IMPORTS,
  LINE_TARGETS,
  type LineField,
  type LinePick,
  type LineValue,
  MAX_LABEL_CHARS,
  MAX_LIST_ENTRIES,
  MAX_LONG_LIST_ENTRIES,
  NO_OBJECTIVE,
  RESULT_FIELDS,
  RESULT_IMPORTS,
  RULE_REQUIREMENTS,
  type Rule,
  type RuleId,
  storedIn,
} from '@open-northland/map-format';
import { type LineContext, liftLine } from './lines.js';
import { withinCap } from './report.js';
import { textIdOf } from './values.js';

/** The condition that keeps a rule of all its conditions from ever holding. */
const NEVER_HOLDS: ConditionLine = { kind: 'never' };
/** A separator's label: a run of at least three hyphens, or such runs around a title. */
const SEPARATOR_LABEL = /^-{3,}(?:(.*?)-{3,})?$/;

/** The pick each opcode is imported as, by the name a decoded line carries. */
type Imports = Readonly<Partial<Record<string, LinePick>>>;
/** The field values that read a buildings group. */
const BUILDING_VALUES: ReadonlySet<LineValue> = new Set([
  'buildings',
  'newBuildings',
  'newBuildingsOrKeep',
  'buildingsOrNone',
]);

/**
 * The object numbers a rule's building slots name. A number only rules name becomes a buildings
 * group when any building slot reads it, since such a slot takes no animals group.
 */
export function buildingSlotNumbers(missions: readonly MapMission[]): Set<number> {
  const numbers = new Set<number>();
  const read = (decoded: Readonly<Record<string, unknown>>, imports: Imports): void => {
    for (const field of imports[String(decoded.opcode)]?.fields ?? []) {
      const [param] = field.into;
      const number = param === undefined ? undefined : decoded[param];
      if (BUILDING_VALUES.has(field.value) && typeof number === 'number') numbers.add(number);
    }
  };
  for (const mission of missions) {
    for (const line of mission.goals) read(decodeOriginalGoal(line), GOAL_IMPORTS);
    for (const line of mission.results) read(decodeOriginalResult(line), RESULT_IMPORTS);
  }
  return numbers;
}

/**
 * A script's `[MissionData]` sections as rules in run order: rule `r<index>` for the section at
 * `index`, so every line that names a rule by index names it by id. A self-activation that leaves the
 * rule on becomes `repeat` (`withoutRepeat`). A `debuginfo` longer than a label is cut to one, a
 * `description` that is no text id is counted as lost, and the section's lines outside the goal and
 * result grammar, which the game reads nothing of, are left out. A `successfullif` the game holds for
 * nothing makes a rule that requires all of its conditions and a `never` beside them. More rules than
 * a folder holds, or more lines than a rule holds, refuse the map. Each separator rule starts a folder
 * (`inFolders`).
 */
export function liftRules(context: LineContext, missions: readonly MapMission[]): Folder[] {
  withinCap(missions.length, MAX_LONG_LIST_ENTRIES, 'the rules');
  return inFolders(missions.map((mission, index) => liftRule(context, mission, index)));
}

/**
 * `rules` in folders `f1`, `f2`, ...: a separator rule starts the next folder and stays its first rule,
 * so run order and every rule index are the source's. A separator is a rule an author wrote as a
 * divider: off, unlisted, without objective, condition or action, named by no line, labelled by
 * `SEPARATOR_LABEL`. Its title labels the folder; without one the folder has no label. The `never` a
 * never-holding rule gets on import is no condition its author wrote.
 */
function inFolders(rules: readonly Rule[]): Folder[] {
  const named = namedRules(rules);
  const folders: { id: FolderId; label?: string; rules: Rule[] }[] = [];
  for (const rule of rules) {
    const title = named.has(rule.id) ? undefined : separatorTitle(rule, (line) => line !== NEVER_HOLDS);
    const current = folders.at(-1);
    if (current !== undefined && (title === undefined || folders.length === MAX_LIST_ENTRIES)) {
      current.rules.push(rule);
    } else {
      folders.push({ id: `f${folders.length + 1}`, ...(title ? { label: title } : {}), rules: [rule] });
    }
  }
  return folders.length > 0 ? folders : [{ id: 'f1', rules: [] }];
}

/**
 * The title a separator rule gives its folder, empty for none; undefined for any other rule. A
 * separator is off, unlisted, without objective or action, labelled by `SEPARATOR_LABEL`, and holds no
 * condition `authored` takes for one its author wrote.
 */
export function separatorTitle(rule: Rule, authored: (line: ConditionLine) => boolean): string | undefined {
  const divider =
    !rule.conditions.some(authored) &&
    rule.actions.length === 0 &&
    rule.active !== true &&
    rule.visible !== true &&
    rule.objective === undefined &&
    rule.repeat !== true;
  const match = divider ? SEPARATOR_LABEL.exec(rule.label?.trim() ?? '') : null;
  return match === null ? undefined : (match[1]?.trim() ?? '');
}

/** The rules a line of `rules` names: switched, probed or read. */
function namedRules(rules: readonly Rule[]): Set<RuleId> {
  const named = new Set<RuleId>();
  const read = (line: ConditionLine | ActionLine, fields: readonly LineField[]): void => {
    for (const field of fields) {
      const value = LINE_TARGETS[field.value] === 'rule' ? storedIn(line, field) : undefined;
      if (typeof value === 'string') named.add(value as RuleId);
    }
  };
  for (const rule of rules) {
    for (const line of rule.conditions) read(line, GOAL_FIELDS[line.kind]);
    for (const line of rule.actions) read(line, RESULT_FIELDS[line.kind]);
  }
  return named;
}

function liftRule(context: LineContext, mission: MapMission, index: number): Rule {
  const { tally } = context;
  const id = `r${index}` as const;

  const name = mission.debugName ?? '';
  if (name.length > MAX_LABEL_CHARS) tally.changed('labelCut');
  const label = name.slice(0, MAX_LABEL_CHARS);

  const description = mission.descriptionStringId ?? NO_OBJECTIVE;
  const objective = description >= 0 ? textIdOf(description) : undefined;
  if (objective !== undefined) context.texts(objective);
  else if (description !== NO_OBJECTIVE) tally.lost('ruleHeaderOutOfRange');

  // Original behavior: a rule whose code is none of these holds for no count of conditions.
  const known: Rule['require'] | undefined = RULE_REQUIREMENTS[mission.successfullIf ?? 0];
  const holdsNever: readonly ConditionLine[] = known === undefined ? [NEVER_HOLDS] : [];
  if (known === undefined) tally.changed('ruleNeverHolds');

  withinCap(mission.goals.length + holdsNever.length, MAX_LIST_ENTRIES, `the conditions of rule ${index}`);
  withinCap(mission.results.length, MAX_LIST_ENTRIES, `the actions of rule ${index}`);
  const conditions = [...mission.goals.map((line) => liftLine(context, 'goal', line, index)), ...holdsNever];
  const actions = mission.results.flatMap((line) => liftLine(context, 'result', line, index) ?? []);
  tally.dropped('undecodedLine', mission.other.length);
  const repeating = withoutRepeat(id, actions);
  if (repeating !== undefined) tally.changed('repeat');
  return {
    id,
    ...(label === '' ? {} : { label }),
    ...(mission.active === true ? { active: true } : {}),
    ...(mission.visible === true ? { visible: true } : {}),
    ...(objective === undefined ? {} : { objective }),
    require: known ?? 'all',
    conditions,
    actions: repeating ?? actions,
    ...(repeating === undefined ? {} : { repeat: true }),
  };
}

/**
 * The actions of rule `id` without its self switch-ons that no later action undoes, or undefined when
 * it has none: the rule's `repeat`, which switches it on after its last action. A firing rule is off
 * while its actions run, and no action reads a rule's switch or the clock its switch-on records, which
 * is the pass's; so a switch-on after the rule's last `switchOffRule` of itself and `switchOffAllRules`
 * leaves it as `repeat` does.
 */
function withoutRepeat(id: RuleId, actions: readonly ActionLine[]): ActionLine[] | undefined {
  const switchesOff = (line: ActionLine) =>
    line.kind === 'switchOffAllRules' || (line.kind === 'switchOffRule' && line.rule === id);
  const lastOff = actions.reduce((last, line, at) => (switchesOff(line) ? at : last), -1);
  const repeats = (line: ActionLine, at: number) =>
    at > lastOff && line.kind === 'switchOnRule' && line.rule === id;
  return actions.some(repeats) ? actions.filter((line, at) => !repeats(line, at)) : undefined;
}
