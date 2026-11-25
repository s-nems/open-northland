import {
  decodeMissionGoal,
  decodeMissionResult,
  type MapMission,
  MISSION_PARAMS,
} from '@open-northland/data';
import {
  type Folder,
  GOAL_FIELDS,
  type LineField,
  MAX_LABEL_CHARS,
  RESULT_FIELDS,
  type Rule,
  TextId,
} from '@open-northland/data/map-format';
import { type LineContext, liftLine } from './lines.js';

/** How many of a rule's conditions must hold, by its `successfullif` code. */
const REQUIRE = ['all', 'any', 'half', 'none'] as const satisfies readonly Rule['require'][];
/** The `description` value a rule without a goal text writes. */
const NO_GOAL_TEXT = -1;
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
 * action becomes `repeat`. A header value the rule cannot hold stays in the rule's `unparsed`.
 */
export function liftRules(context: LineContext, missions: readonly MapMission[]): Folder[] {
  return [{ id: ONLY_FOLDER, rules: missions.map((mission, index) => liftRule(context, mission, index)) }];
}

function liftRule(context: LineContext, mission: MapMission, index: number): Rule {
  const { tally } = context;
  const id = `r${index}` as const;
  const unparsed = mission.other.map(({ key, values }) => ({ key, values: [...values] }));

  const name = mission.debugName ?? '';
  const labelled = name.length > 0 && name.length <= MAX_LABEL_CHARS;
  if (name.length > MAX_LABEL_CHARS) {
    unparsed.push({ key: 'debuginfo', values: [name] });
    tally.unparsed('labelTooLong');
  }

  const description = mission.descriptionStringId ?? NO_GOAL_TEXT;
  const goalText = description >= 0 ? TextId.safeParse(`t${description}`).data : undefined;
  if (goalText !== undefined) context.texts(goalText);
  else if (description !== NO_GOAL_TEXT) {
    unparsed.push({ key: 'description', values: [String(description)] });
    tally.unparsed('ruleHeaderOutOfRange');
  }

  const code = mission.successfullIf ?? 0;
  const require = REQUIRE[code];
  if (require === undefined) {
    unparsed.push({ key: 'successfullif', values: [String(code)] });
    tally.changed('ruleNeverHolds');
  }

  const conditions = mission.goals.map((line) => liftLine(context, 'goal', line));
  const actions = mission.results.map((line) => liftLine(context, 'result', line));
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
    ...(require === undefined ? { skip: true } : {}),
    ...(unparsed.length === 0 ? {} : { unparsed }),
  };
}
