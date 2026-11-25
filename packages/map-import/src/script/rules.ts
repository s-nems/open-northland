import {
  decodeMissionGoal,
  decodeMissionResult,
  type MapMission,
  MISSION_PARAMS,
} from '@open-northland/data';
import {
  type Folder,
  GOAL_FIELDS,
  type GoalLine,
  INT32_MAX,
  type LineField,
  MAX_LABEL_CHARS,
  MAX_LIST_ENTRIES,
  MAX_LONG_LIST_ENTRIES,
  RESULT_FIELDS,
  type Rule,
  TextId,
} from '@open-northland/data/map-format';
import { cutTokens, keptLines } from './kept-lines.js';
import { type LineContext, liftLine } from './lines.js';
import { ScriptRefused, withinCap } from './report.js';

/** How many of a rule's conditions must hold, by its `successfullif` code. */
const REQUIRE = ['all', 'any', 'half', 'none'] as const satisfies readonly Rule['require'][];
/** The `description` value a rule without a goal text writes. */
const NO_GOAL_TEXT = -1;
/**
 * The seconds of the time condition a rule that never holds gets: the longest time the format stores,
 * about 68 years of play. Approximation: in the game a rule whose `successfullif` is none of 0..3
 * holds for no count of conditions; stored, it needs every condition and this one, so it holds one
 * condition more than its source and would hold once that time had passed with every other condition
 * true. Its conditions are still evaluated, it lists its goal text, and a probe of it answers false.
 */
export const NEVER_SECONDS = INT32_MAX;
/** The folder a converted script's rules stand in. */
const ONLY_FOLDER = 'f1';

type OpcodeFields = Readonly<Record<string, readonly LineField[]>>;

/**
 * The object numbers a rule's building slots name. A number only rules name becomes a buildings
 * group when any building slot reads it, since such a slot takes no animals group.
 */
export function buildingSlotNumbers(missions: readonly MapMission[]): Set<number> {
  const numbers = new Set<number>();
  const read = (decoded: Readonly<Record<string, unknown>>, fields: OpcodeFields): void => {
    for (const field of fields[String(decoded.opcode)] ?? []) {
      const [kind] = field.params;
      const number = kind === undefined ? undefined : decoded[MISSION_PARAMS[kind].field];
      if (field.value === 'buildings' && typeof number === 'number') numbers.add(number);
    }
  };
  for (const mission of missions) {
    for (const line of mission.goals) read(decodeMissionGoal(line), GOAL_FIELDS);
    for (const line of mission.results) read(decodeMissionResult(line), RESULT_FIELDS);
  }
  return numbers;
}

/**
 * A script's `[MissionData]` sections as the rules of one folder: rule `r<index>` for the section at
 * `index`, so every line that names a rule by index names it by id. A self-activation as the last
 * action becomes `repeat`. A header value the rule cannot hold stays in the rule's `unparsed`, and a
 * `successfullif` the game holds for nothing makes a rule that never holds ({@link NEVER_SECONDS}).
 * More rules than a folder holds, or more lines than a rule holds, refuse the map.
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

  const code = mission.successfullIf ?? 0;
  const require = REQUIRE[code];
  const never: GoalLine[] = [];
  if (require === undefined) {
    header.push({ key: 'successfullif', values: [String(code)] });
    never.push({ op: 'TimeGone', seconds: NEVER_SECONDS });
    tally.changed('ruleNeverHolds');
  }

  withinCap(mission.goals.length, MAX_LIST_ENTRIES, `the conditions of rule ${index}`);
  // A full rule has no room for the condition that keeps it from holding.
  if (mission.goals.length + never.length > MAX_LIST_ENTRIES)
    throw new ScriptRefused(`rule ${index} never holds and is full, with no room for the time that says so`);
  withinCap(mission.results.length, MAX_LIST_ENTRIES, `the actions of rule ${index}`);
  const conditions = [...mission.goals.map((line) => liftLine(context, 'goal', line)), ...never];
  const actions = mission.results.map((line) => liftLine(context, 'result', line));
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
    require: require ?? 'all',
    conditions,
    actions,
    ...(repeat ? { repeat: true } : {}),
    ...(unparsed.length === 0 ? {} : { unparsed }),
  };
}
