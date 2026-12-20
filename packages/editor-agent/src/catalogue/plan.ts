import {
  type Figure,
  MAP_AI_COMBINED_CONDITIONS,
  MAP_AI_CONDITION_SLOTS,
  MAX_SCHEDULE_SECONDS,
} from '@open-northland/data';
import {
  blankCondition,
  blankTask,
  CONDITION_KINDS,
  isPlanCondition,
  isPlanFlag,
  judgedSeldom,
  type PlanCondition,
  type PlanTask,
  type RowDefaults,
  TASK_KINDS,
  type TaskKind,
  weighted,
} from '@open-northland/editor/players';
import {
  type PlanNames,
  planConditionSentence,
  planTaskSentence,
  type SentenceContext,
} from '@open-northland/editor/rules';
import {
  AI_ATTACK_ORDERS,
  AI_REQUIRES,
  AiCondition,
  AiTask,
  BUILD_COUNT_MAX,
  BUILD_DEFAULT_COUNT,
  CASUALTY_TALLIES,
  ComputerSeat,
  ComputerSwitch,
  type ConditionId,
  FORCE_RATIO_MAX_PCT,
  GROUP_ID_PREFIXES,
  type MapContentNames,
  TOWER_ARCHERS_MAX,
} from '@open-northland/map-format';
import type { z } from 'zod';
import { PLAN_CHECK_SECONDS } from './concepts.js';
import type { CatalogueEntry } from './entry.js';
import { EXAMPLE_SEAT, exampleValues, OTHER_SEAT, SEAT_TRIBE_TEXT } from './lines.js';
import { templateText } from './template.js';
import { valueKey } from './values.js';

/** The seat field form that stands for every seat but the plan's own. */
const OTHER_SEATS = 'others';

const REF_KEY = 'plan:ref';
const FLAG_KEY = 'plan:flag';
const SOLDIERS_KEY = 'plan:soldiers';
const ID_KEY = 'plan:id';
const SECONDS_KEY = 'plan:seconds';
const WEIGHT_KEY = 'plan:weight';
const OTHERS_KEY = 'plan:seatOthers';

/** The plan's own legend lines, by key. */
export const PLAN_LEGEND: ReadonlyMap<string, string> = new Map([
  [
    ID_KEY,
    `id: a condition's id "c<n>", n its slot 0..${MAP_AI_CONDITION_SLOTS - 1}, which no other condition of the seat's plan holds (a signal condition holds its signal's); written only in a whole plan's replace, as add_condition assigns it`,
  ],
  [
    REF_KEY,
    'ref: a condition of the same plan by its id ("c3"), a signal condition by its signal ("sg1"), a $name of an earlier add_condition, "always" or "never"; of takes neither of the last two',
  ],
  [
    FLAG_KEY,
    'true: a flag written only while on; leave it out for off. sticky keeps a condition held once it held',
  ],
  [
    SOLDIERS_KEY,
    'soldiers: {"min": n, "max": n}: the task takes at least min soldiers or none, at most max; without max it has no cap',
  ],
  [SECONDS_KEY, `planSeconds: seconds of game time 0..${MAX_SCHEDULE_SECONDS}`],
  [WEIGHT_KEY, "weight: 1 or more, the task's share of the free soldiers beside the other tasks that hold"],
  [OTHERS_KEY, 'seat|"others": a seat, or "others": any seat but the plan\'s own'],
]);

/** A field of a plan row: its type in a signature and the legend key that explains it. */
interface PlanField {
  readonly type: string;
  readonly key?: string;
}

const SECONDS: PlanField = { type: 'planSeconds', key: SECONDS_KEY };
const FLAG: PlanField = { type: 'true', key: FLAG_KEY };
const SEAT: PlanField = { type: 'seat', key: valueKey('seat') };
const REF: PlanField = { type: 'ref', key: REF_KEY };
const quoted = (options: readonly string[]) => options.map((option) => JSON.stringify(option)).join('|');

/** Every field a plan row of the format may hold, by name, as a signature names its type. */
const PLAN_FIELDS: { readonly [field: string]: PlanField } = {
  id: { type: 'id', key: ID_KEY },
  label: { type: 'string' },
  seconds: SECONDS,
  minSeconds: SECONDS,
  maxSeconds: SECONDS,
  delaySeconds: SECONDS,
  onSeconds: SECONDS,
  offSeconds: SECONDS,
  sticky: FLAG,
  enemiesOnly: FLAG,
  soldiersOnly: FLAG,
  finishedOnly: FLAG,
  raisedAtStart: FLAG,
  onDeactivation: FLAG,
  inactive: FLAG,
  once: FLAG,
  require: { type: quoted(AI_REQUIRES) },
  conditions: {
    type: `[ref, ...] 1..${MAP_AI_COMBINED_CONDITIONS}; "not" takes 1, "either" 2`,
    key: REF_KEY,
  },
  of: REF,
  from: SEAT,
  to: SEAT,
  seer: SEAT,
  seen: SEAT,
  seat: SEAT,
  stance: { type: 'stance', key: valueKey('stance') },
  area: { type: 'area', key: valueKey('area') },
  houseType: { type: 'houseType', key: valueKey('houseType') },
  count: { type: 'count', key: valueKey('count') },
  signal: { type: 'signal', key: valueKey('signal') },
  weight: { type: 'weight', key: WEIGHT_KEY },
  condition: REF,
  soldiers: { type: '{min, max?}', key: SOLDIERS_KEY },
  rally: { type: 'point', key: valueKey('point') },
  point: { type: 'point', key: valueKey('point') },
  orders: { type: quoted(AI_ATTACK_ORDERS) },
  figure: { type: 'figure', key: valueKey('figure') },
  into: { type: `people group id "${GROUP_ID_PREFIXES.people}<n>"|"none"` },
  victim: SEAT,
  attacker: SEAT,
  good: { type: 'good', key: valueKey('good') },
  amount: { type: 'count', key: valueKey('count') },
  tally: { type: quoted(CASUALTY_TALLIES), key: valueKey('casualtyTally') },
  counter: { type: 'counter', key: valueKey('counter') },
  comparison: { type: 'counterComparison', key: valueKey('counterComparison') },
  value: { type: 'counterValue', key: valueKey('counterValue') },
  atLeastPct: { type: `1..${FORCE_RATIO_MAX_PCT}` },
  range: { type: 'range', key: valueKey('range') },
  parts: { type: `[${quoted(ComputerSwitch.options)}, ...] each once, at least one` },
  on: { type: 'true|false' },
  rule: { type: 'rule', key: valueKey('rule') },
  target: SEAT,
  route: { type: 'route', key: valueKey('route') },
  pauseSeconds: SECONDS,
  landAt: { type: 'point', key: valueKey('point') },
  vehicleType: { type: 'vehicleType', key: valueKey('vehicleType') },
  archers: { type: `1..${TOWER_ARCHERS_MAX}` },
};
/** Fields of a seat's whole plan. */
const SEAT_FIELDS: { readonly [field: string]: PlanField } = {
  seat: SEAT,
  disabled: FLAG,
  planOnly: FLAG,
  switchedOff: { type: `[${quoted(ComputerSwitch.options)}, ...]` },
  civilians: { type: '{target?: count, cap?: count}' },
  idleArea: { type: 'area', key: valueKey('area') },
  conditions: { type: '[condition, ...]' },
  tasks: { type: '[task, ...]' },
};

type Shape = { readonly [field: string]: z.ZodType };
type Option = { readonly shape: Shape & { readonly kind: z.ZodLiteral<string> } };
const OPTIONS: readonly Option[] = [...AiCondition.options, ...AiTask.options];

/** The fields of the plan row of `kind`, as the format's schema lists them. */
function rowShape(kind: string): Shape {
  const option = OPTIONS.find((each) => each.shape.kind.value === kind);
  if (option === undefined) throw new Error(`plan: the format has no row ${kind}`);
  return option.shape;
}

/** The plan field names of the format, each kind's, for a test to hold the table to. */
export function planFieldNames(): { readonly rows: readonly string[]; readonly seat: readonly string[] } {
  const rows = OPTIONS.flatMap((option) => Object.keys(option.shape));
  return {
    rows: [...new Set(rows)].filter((field) => field !== 'kind'),
    seat: Object.keys(ComputerSeat.shape),
  };
}

const isOptional = (schema: z.ZodType): boolean => schema.safeParse(undefined).success;

function signature(shape: Shape, fields: { readonly [field: string]: PlanField }): string {
  const parts = Object.entries(shape).flatMap(([name, schema]) => {
    if (name === 'kind') return [];
    const field = fields[name];
    if (field === undefined) throw new Error(`plan: field ${name} has no type`);
    if (name === 'tribe') return [`tribe?: tribe = ${SEAT_TRIBE_TEXT}`];
    const type =
      name === 'seat' && schema.safeParse(OTHER_SEATS).success ? `seat|"${OTHER_SEATS}"` : field.type;
    // A row op leaves a condition's id out: the server assigns it.
    const optional = isOptional(schema) || name === ASSIGNED_ID;
    return [`${name}${optional ? '?' : ''}: ${type}`];
  });
  return `{${parts.join(', ')}}`;
}

function legendOf(shape: Shape, fields: { readonly [field: string]: PlanField }): string[] {
  const keys = Object.entries(shape).flatMap(([name, schema]) => {
    const key = fields[name]?.key;
    if (key === undefined) return [];
    return name === 'seat' && schema.safeParse(OTHER_SEATS).success ? [key, OTHERS_KEY] : [key];
  });
  return [...new Set(keys)];
}

/** The template row of a kind: flags off, so the sentence reads the row's own words alone. */
function withoutFlags<Row extends PlanCondition | PlanTask>(row: Row): Row {
  const kept = Object.entries(row).filter(([field]) => !isPlanFlag(row, field));
  // Only flags, which every row may leave out, are dropped.
  return Object.fromEntries(kept) as Row;
}

/** `row` as an add_condition or add_task op writes it: its kind first, no id, which the server
 *  assigns, its places filled, a reference to a condition the answer that always holds and a delay's
 *  the $name an earlier add_condition gives, as a delay waits for a condition. */
function addValue(row: PlanCondition | PlanTask): Readonly<Record<string, unknown>> {
  const { kind, ...fields } = row;
  const out: Record<string, unknown> = { kind, ...fields };
  delete out[ASSIGNED_ID];
  if ('area' in row && row.area === null) out.area = 'a1';
  if ('rally' in row && row.rally === null) out.rally = 'p1';
  if ('point' in row && row.point === null) out.point = 'p1';
  if ('landAt' in row && row.landAt === null) out.landAt = 'p1';
  if ('route' in row && row.route === null) out.route = 'rt1';
  if ('condition' in row && row.condition === null) out.condition = ALWAYS_REF;
  if (row.kind === 'delayedChange' && row.of === null) out.of = EXAMPLE_NAME;
  if (row.kind === 'combined') out.conditions = row.conditions.map((ref) => ref ?? ALWAYS_REF);
  if (row.kind === 'switchOnRule' && row.rule === null) out.rule = EXAMPLE_RULE;
  return out;
}

/** The field of a condition the server assigns, which a row op leaves out. */
const ASSIGNED_ID = 'id';
/** What an example's reference to a condition names: the answer that always holds, or, for a delay,
 *  which waits for a condition, the $name an earlier add_condition of the batch gives. */
const ALWAYS_REF = 'always';
const EXAMPLE_NAME = '$enemyNear';
/** The id a blank condition is made with, which an example leaves out. */
const BLANK_ID: ConditionId = 'c1';
const EXAMPLE_SIGNAL = 'sg2';
const EXAMPLE_COUNTER = 'ct1';
const EXAMPLE_RULE = 'r1';

const PLAN_NAMES: PlanNames = {
  condition: () => undefined,
  signal: () => undefined,
  orders: (orders) => orders,
};

/** When each task kind runs, by the game's check of the plan (concept "plan"). */
const TASK_RUNS: Readonly<Record<TaskKind, string>> = {
  defend: 'Holds its soldiers from the check its condition holds until a check it does not.',
  attack:
    'Holds its soldiers from the check its condition holds until a check it does not; each change of a plan condition gathers the band anew.',
  spawnPeople: `Spawns its count at each check where some plan condition turned on or off while its own holds, every ${PLAN_CHECK_SECONDS} s at most; once: true spawns only the first time. A timerCycle on for 10 s with nothing else changing spawns once per window.`,
  setStance: 'Runs at the first check its condition holds, and never again.',
  disband: 'Runs at the first check its condition holds, and never again.',
  setParts:
    "Turns its parts of the seat's computer player on (on: true) or off at each check where its condition turned true; of two such tasks acting at one check the later in the list has the last word. The switch is saved with the game and overrides switchedOff; under planOnly or disabled no part runs.",
  switchOnRule:
    'Switches its rule on at each check where its condition turned true, recording the activation as a rule switching it on does; the rule is judged from the next rule check on.',
  attackSeat:
    "Holds its soldiers while its condition holds and the seat stands as an enemy to target: the band gathers at rally and strikes target's building nearest rally, then the next once that one falls, then its people; with nothing of target left it takes nobody.",
  build: `While its condition holds, keeps count (1..${BUILD_COUNT_MAX}, absent ${BUILD_DEFAULT_COUNT}) buildings of houseType's upgrade line standing or going up inside area: at each check it orders a site, on the free spot nearest area's centre the seat may build on, for each one missing, and orders one again for one razed. The seat's builders raise it and its stores pay for it; a house type the seat may not build yet, and an area with no free spot, wait.`,
  landing:
    "Holds its soldiers while its condition holds: the band gathers at rally and boards one of the seat's ships moored empty on rally's land (of vehicleType; without it any ship that carries people), as many men as it seats, sails to the shore of its water nearest landAt, sets every man ashore and attacks area. Without such a ship it waits at rally. Once aboard the voyage goes on to its shore even if the condition stops holding; the ship stays there, so each landing takes another ship.",
  patrol:
    "Holds its soldiers while its condition holds: the band walks route's nodes in order and from the last on to the first, round again, fighting what it meets as orders tell it, and stands pauseSeconds at each node once it is there. The round goes on where it stopped when the condition holds again.",
  manTowers:
    "While its condition holds, every finished tower of the seat keeps archers men (absent: every post) in peace too and once a raid is over, dealt over its posts one at a time in turn, none past a post's own count: 5 on a tower of two posts of 4 is 3 and 2. Of several holding, the largest wins. A post whose class the seat has no free archer of stays short.",
};

function rowNotes(row: PlanCondition | PlanTask): string[] {
  if (row.kind === 'signalRaised')
    return ['Its signal names it in place of an id and gives it its slot; a rule raises it with setSignal.'];
  if (row.kind === 'buildingInArea')
    return [
      'Without houseType it counts any building.',
      'The game judges area conditions less often than others.',
    ];
  if (row.kind === 'forceInArea')
    return [
      "Holds while the plan's own soldiers in the area number at least atLeastPct percent of the soldiers there of the seats it holds as enemies; with no enemy soldier there it holds.",
      'The game judges area conditions less often than others.',
    ];
  if (row.kind === 'seatDefenceless')
    return [
      'Holds while seat owns no building that can be put in defence mode (headquarters, barracks and towers in the standard content); a foundation still rising does not count, a building being upgraded does.',
    ];
  if (row.kind === 'enemyNearBuildings')
    return [
      "Holds while a person or vehicle of a seat that seat holds as an enemy, a passenger where his carrier stands, is within range hexes of a building of seat, a construction site included, measured to the building's own node as the rule kind seatNearBuildings measures; with soldiersOnly only fighters and heroes count.",
      'The game judges it as seldom as the area conditions.',
    ];
  if (row.kind === 'seatAttacked') return ['Once a blow of the attacker hurt the victim it stays true.'];
  if (row.kind === 'casualtyCount') return ["Counts from the map's start."];
  if (row.kind === 'randomTimeSinceStart')
    return [
      "Draws its moment once, uniformly from minSeconds to maxSeconds after the map's start, both included, and holds from then on; minSeconds is at most maxSeconds.",
    ];
  if (row.kind === 'delayedChange')
    return [
      `of names a condition of the plan: its id, or the "as" $name an earlier add_condition of the batch gives.`,
    ];
  if (isPlanCondition(row))
    return judgedSeldom(row.kind) ? ['The game judges area conditions less often than others.'] : [];
  const kind: TaskKind = row.kind;
  const notes = [TASK_RUNS[kind]];
  if (weighted(kind))
    notes.push('Its weight shares the free soldiers among the defend and attack tasks that hold.');
  if (kind === 'defend') notes.push('With min above 0 and no max it takes nobody.');
  return notes;
}

/** The plan's entries: the seat's plan, then every condition kind and every task kind. */
export function planEntries(context: SentenceContext, names: MapContentNames): readonly CatalogueEntry[] {
  const values = exampleValues(names);
  const defaults: RowDefaults = {
    seat: EXAMPLE_SEAT,
    other: OTHER_SEAT,
    // The example's figure passes the format's figure schema.
    figure: values.figure as Figure,
    good: String(values.good),
    house: String(values.houseType),
    signal: EXAMPLE_SIGNAL,
    counter: EXAMPLE_COUNTER,
  };
  const entry = (
    row: PlanCondition | PlanTask,
    shape: Shape,
    sentence: ReturnType<typeof planTaskSentence>,
  ): CatalogueEntry => {
    const fields = new Set([...Object.keys(shape), 'min', 'max']);
    return {
      section: 'plan',
      name: row.kind,
      signature: signature(shape, PLAN_FIELDS),
      sentence: templateText(sentence, fields),
      example: JSON.stringify(addValue(row)),
      notes: rowNotes(row),
      terms: [isPlanCondition(row) ? 'condition' : 'task', ...Object.keys(shape)],
      legend: legendOf(shape, PLAN_FIELDS),
    };
  };
  const conditions = CONDITION_KINDS.flatMap((kind) => {
    const row = blankCondition(kind, BLANK_ID, null, defaults);
    if (row === null) throw new Error(`plan: no blank ${kind}`);
    const sentence = planConditionSentence(withoutFlags(row), EXAMPLE_SEAT, context, PLAN_NAMES);
    return [entry(row, rowShape(kind), sentence)];
  });
  const tasks = TASK_KINDS.map((kind) => {
    const row = blankTask(kind, defaults);
    const sentence = planTaskSentence(withoutFlags(row), EXAMPLE_SEAT, context, PLAN_NAMES);
    return entry(row, rowShape(kind), sentence);
  });
  const seat: CatalogueEntry = {
    section: 'plan',
    name: 'seatPlan',
    signature: signature(ComputerSeat.shape, SEAT_FIELDS),
    sentence:
      "A computer seat's plan: the conditions it watches, each by its id, and the tasks it runs beside the game's computer player.",
    example: JSON.stringify({ seat: EXAMPLE_SEAT, conditions: [], tasks: [] }),
    notes: [
      "disabled: neither the plan nor the computer player runs. planOnly: only the plan's tasks run.",
      'switchedOff names the parts of the computer player that stop; see concepts "plan".',
    ],
    terms: ['computer', 'ai', 'seat', ...Object.keys(ComputerSeat.shape)],
    legend: legendOf(ComputerSeat.shape, SEAT_FIELDS),
  };
  return [seat, ...conditions, ...tasks];
}

/** The tables a test holds to the format's fields. */
export const PLAN_FIELD_TABLES = { rows: PLAN_FIELDS, seat: SEAT_FIELDS } as const;
