import { decodeOriginalGoal, decodeOriginalResult, type MapMission } from '@open-northland/data';
import {
  type ConditionLine,
  type Folder,
  GOAL_IMPORTS,
  type LinePick,
  type LineValue,
  MAX_LABEL_CHARS,
  MAX_LIST_ENTRIES,
  MAX_LONG_LIST_ENTRIES,
  NO_OBJECTIVE,
  RESULT_IMPORTS,
  RULE_REQUIREMENTS,
  type Rule,
} from '@open-northland/map-format';
import { type LineContext, liftLine } from './lines.js';
import { withinCap } from './report.js';
import { textIdOf } from './values.js';

/** The folder a converted script's rules stand in. */
const ONLY_FOLDER = 'f1';
/** The condition that keeps a rule of all its conditions from ever holding. */
const NEVER_HOLDS: ConditionLine = { kind: 'never' };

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
 * A script's `[MissionData]` sections as the rules of one folder: rule `r<index>` for the section at
 * `index`, so every line that names a rule by index names it by id. A self-activation as the last
 * action becomes `repeat`. A `debuginfo` longer than a label is cut to one, a `description` that is no
 * text id is counted as lost, and the section's lines outside the goal and result grammar, which the
 * game reads nothing of, are left out. A `successfullif` the game holds for nothing makes a rule that
 * requires all of its conditions and a `never` beside them. More rules than a folder holds, or more
 * lines than a rule holds, refuse the map.
 */
export function liftRules(context: LineContext, missions: readonly MapMission[]): Folder[] {
  withinCap(missions.length, MAX_LONG_LIST_ENTRIES, 'the rules');
  return [{ id: ONLY_FOLDER, rules: missions.map((mission, index) => liftRule(context, mission, index)) }];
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
  const last = actions.at(-1);
  const repeat = last?.kind === 'switchOnRule' && last.rule === id;
  if (repeat) {
    actions.pop();
    tally.changed('repeat');
  }
  return {
    id,
    ...(label === '' ? {} : { label }),
    ...(mission.active === true ? { active: true } : {}),
    ...(mission.visible === true ? { visible: true } : {}),
    ...(objective === undefined ? {} : { objective }),
    require: known ?? 'all',
    conditions,
    actions,
    ...(repeat ? { repeat: true } : {}),
  };
}
