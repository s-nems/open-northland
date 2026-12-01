import { decodeOriginalGoal, decodeOriginalResult, type MapMission } from '@open-northland/data';
import {
  type Folder,
  GOAL_FIELDS,
  GOAL_OPCODES,
  type LineField,
  type LineValue,
  MAX_LABEL_CHARS,
  MAX_LIST_ENTRIES,
  MAX_LONG_LIST_ENTRIES,
  NO_GOAL_TEXT,
  RESULT_FIELDS,
  RESULT_OPCODES,
  RULE_REQUIREMENTS,
  type Rule,
  TextId,
} from '@open-northland/data/map-format';
import { cutTokens, keptLines } from './kept-lines.js';
import { type LineContext, liftLine } from './lines.js';
import { withinCap } from './report.js';

/** How many conditions must hold by `successfullif` code, the codes the original gives a meaning. */
const REQUIRED_BY_CODE: readonly (Rule['require'] | undefined)[] = RULE_REQUIREMENTS.filter(
  (require) => require !== 'never',
);
/** The folder a converted script's rules stand in. */
const ONLY_FOLDER = 'f1';

type OpcodeFields = Readonly<Record<string, readonly LineField[]>>;
/** The field tables by the original's opcode names, as a decoded line names its kind. */
function byOpcode(fields: OpcodeFields, opcodes: Readonly<Record<string, string>>): OpcodeFields {
  return Object.fromEntries(Object.entries(fields).map(([kind, list]) => [opcodes[kind] ?? kind, list]));
}
const GOALS_BY_OPCODE = byOpcode(GOAL_FIELDS, GOAL_OPCODES);
const RESULTS_BY_OPCODE = byOpcode(RESULT_FIELDS, RESULT_OPCODES);
/** The field values that read a buildings group. */
const BUILDING_VALUES: ReadonlySet<LineValue> = new Set(['buildings', 'newBuildings']);

/**
 * The object numbers a rule's building slots name. A number only rules name becomes a buildings
 * group when any building slot reads it, since such a slot takes no animals group.
 */
export function buildingSlotNumbers(missions: readonly MapMission[]): Set<number> {
  const numbers = new Set<number>();
  const read = (decoded: Readonly<Record<string, unknown>>, fields: OpcodeFields): void => {
    for (const field of fields[String(decoded.opcode)] ?? []) {
      const [param] = field.into;
      const number = param === undefined ? undefined : decoded[param];
      if (BUILDING_VALUES.has(field.value) && typeof number === 'number') numbers.add(number);
    }
  };
  for (const mission of missions) {
    for (const line of mission.goals) read(decodeOriginalGoal(line), GOALS_BY_OPCODE);
    for (const line of mission.results) read(decodeOriginalResult(line), RESULTS_BY_OPCODE);
  }
  return numbers;
}

/**
 * A script's `[MissionData]` sections as the rules of one folder: rule `r<index>` for the section at
 * `index`, so every line that names a rule by index names it by id. A self-activation as the last
 * action becomes `repeat`. A header value the rule cannot hold stays in the rule's `unparsed`, and a
 * `successfullif` the game holds for nothing makes a rule that requires `never`. More rules than a
 * folder holds, or more lines than a rule holds, refuse the map.
 */
export function liftRules(context: LineContext, missions: readonly MapMission[]): Folder[] {
  withinCap(missions.length, MAX_LONG_LIST_ENTRIES, 'the rules');
  return [{ id: ONLY_FOLDER, rules: missions.map((mission, index) => liftRule(context, mission, index)) }];
}

function liftRule(context: LineContext, mission: MapMission, index: number): Rule {
  const { tally } = context;
  const id = `r${index}` as const;
  const header: { key: string; values: string[] }[] = [];

  const name = mission.debugName ?? '';
  const labelled = name.length > 0 && name.length <= MAX_LABEL_CHARS;
  if (name.length > MAX_LABEL_CHARS) {
    header.push({ key: 'debuginfo', values: [name] });
    tally.unparsed('labelTooLong');
  }

  const description = mission.descriptionStringId ?? NO_GOAL_TEXT;
  const goalText = description >= 0 ? TextId.safeParse(`t${description}`).data : undefined;
  if (goalText !== undefined) context.texts(goalText);
  else if (description !== NO_GOAL_TEXT) {
    header.push({ key: 'description', values: [String(description)] });
    tally.unparsed('ruleHeaderOutOfRange');
  }

  // Original behavior: a rule whose code is none of these holds for no count of conditions.
  const require = REQUIRED_BY_CODE[mission.successfullIf ?? 0] ?? 'never';
  if (require === 'never') tally.changed('ruleNeverHolds');

  withinCap(mission.goals.length, MAX_LIST_ENTRIES, `the conditions of rule ${index}`);
  withinCap(mission.results.length, MAX_LIST_ENTRIES, `the actions of rule ${index}`);
  const conditions = mission.goals.map((line) => liftLine(context, 'goal', line, index));
  const actions = mission.results.flatMap((line) => liftLine(context, 'result', line, index) ?? []);
  const other = mission.other.map(({ key, values }) => ({ key, values: cutTokens(values, tally) }));
  const unparsed = keptLines(header, other, tally, `the kept lines of rule ${index}`);
  const last = actions.at(-1);
  const repeat = last?.op === 'ActivateMission' && last.rule === id;
  if (repeat) {
    actions.pop();
    tally.changed('repeat');
  }
  return {
    id,
    ...(labelled ? { label: name } : {}),
    active: mission.active ?? false,
    visible: mission.visible ?? false,
    ...(goalText === undefined ? {} : { goalText }),
    require,
    conditions,
    actions,
    ...(repeat ? { repeat: true } : {}),
    ...(unparsed.length === 0 ? {} : { unparsed }),
  };
}
