import {
  GOAL_FIELDS,
  type LineField,
  NUMBER_SOURCE_FIELDS,
  type NumberSourceKind,
  RESULT_FIELDS,
} from '@open-northland/map-format';
import { NEGATED_GOALS, SHORTCUT_ROWS } from '../../src/rules/catalogue.js';
import { shownSlot } from '../../src/rules/figure-slots.js';
import { goalRow, type RowView, resultRow } from '../../src/rules/rows.js';
import { isCountForms, SOURCE_SLOT, type TemplateEntry } from '../../src/rules/sentences/line.js';
import { parseTemplate, placeholders } from '../../src/rules/sentences/template.js';
import type { PlanVocabulary, RuleVocabulary } from '../../src/rules/sentences/vocabulary.js';
import { isBuildingPart, readInWords } from '../../src/rules/slots.js';

type Group = 'time' | 'rule' | 'short' | 'endings' | 'values';
type Expected = { readonly [G in Group]: { readonly [K in keyof RuleVocabulary[G]]: readonly string[] } };

const RULE_PARTS = ['conditions', 'actions', 'ending'];
const TIMED_PARTS = ['time', 'actions', 'ending'];

/** The placeholders each word of the rule frame names. */
const EXPECTED: Expected = {
  time: { afterStart: ['seconds'], every: ['seconds'], pause: ['seconds'], notYet: ['seconds'] },
  rule: {
    all: RULE_PARTS,
    any: RULE_PARTS,
    half: RULE_PARTS,
    none: RULE_PARTS,
    notSo: RULE_PARTS,
    notCondition: ['condition'],
    atStart: ['actions', 'ending'],
    onSwitch: ['actions', 'ending'],
    afterTime: TIMED_PARTS,
    afterTimeWhen: [...TIMED_PARTS, 'conditions'],
    every: TIMED_PARTS,
    everyWhen: [...TIMED_PARTS, 'conditions'],
    pause: ['conditions', 'time'],
    never: ['actions'],
    empty: [],
    divider: [],
    forSeats: ['seats'],
  },
  short: { none: ['conditions'], notSo: ['conditions'] },
  endings: { once: [], repeat: [], repeatUnpaced: ['time'] },
  values: {
    seat: ['number', 'name'],
    wild: [],
    every: [],
    thisSeat: [],
    ownUnits: [],
    enemyUnits: [],
    quoted: ['text'],
    untaggedPeople: ['number'],
    untaggedVehicles: ['number'],
    untaggedBuildings: ['number'],
    untaggedAnimals: ['number'],
    noGroup: ['number'],
    ownGroups: [],
    ofPeople: ['figure', 'people'],
    monsterForm: ['monster', 'form'],
    female: ['figure'],
    male: ['figure'],
    numbered: ['number'],
    sharedNumbered: ['number'],
    density: ['percent'],
    tint: ['colour'],
    noTint: [],
    ownLook: [],
    ownForm: [],
    emptyChest: [],
    following: ['group'],
    wholeMap: [],
    everywhere: [],
    mapMusic: [],
    point: ['x', 'y'],
    area: ['x', 'y', 'range'],
    square: ['x', 'y', 'range'],
    route: ['x', 'y', 'toX', 'toY'],
    hexes: ['count'],
    minutes: ['minutes'],
    seconds: ['seconds'],
    minutesSeconds: ['minutes', 'seconds'],
    limit: ['count'],
    all: [],
    sightRange: ['count'],
    normalSight: [],
    rule: ['number'],
    namedRule: ['number', 'name'],
    campaignMap: ['campaign', 'mission'],
    noText: [],
    list: [],
    otherTraits: ['mask'],
    none: [],
  },
};

/** The fields a template may show: a flag or a closed choice is read by the template's reading,
 *  never printed, and a building's set, variant and stage are picked with its house type. */
export function shownFields(fields: readonly LineField[]): readonly LineField[] {
  return fields.filter((field) => !readInWords(field) && !isBuildingPart(field));
}

/** Each form of an entry by its reading and plural form: `on`, `on/few`, `few`. */
function formsOf(entry: TemplateEntry): readonly (readonly [string, string])[] {
  if (typeof entry === 'string') return [['', entry]];
  if (isCountForms(entry)) return Object.entries(entry);
  return Object.entries(entry).flatMap(([reading, form]) =>
    typeof form === 'string'
      ? [[reading, form] as const]
      : formsOf(form).map(([plural, text]) => [`${reading}/${plural}`, text] as const),
  );
}

const PLURALS = ['one', 'few', 'many'];

/** The form labels a row's template comes in: its readings, each in every plural form if counted. */
function formsAskedFor(row: RowView): string {
  const readings = row.readings?.names ?? [''];
  const labels = readings.flatMap((reading) =>
    row.counted === undefined
      ? [reading]
      : PLURALS.map((plural) => (reading === '' ? plural : `${reading}/${plural}`)),
  );
  return labels.sort().join();
}

/** What a form shows: its slots, and its optional parts in brackets. */
function showing(template: string): string {
  const names = parseTemplate(template).map((token) =>
    token.kind === 'optional' ? `[${token.name}]` : token.kind === 'slot' ? token.name : '',
  );
  return [...new Set(names.filter((name) => name !== ''))].sort().join(' ');
}

function lineProblems(
  where: string,
  // A catalogue that does not type-check against the vocabulary may still lack an entry.
  entry: TemplateEntry | undefined,
  reference: TemplateEntry,
  fields: readonly LineField[],
  row: RowView,
): readonly string[] {
  if (entry === undefined) return [`${where}: missing`];
  const problems: string[] = [];
  const own = new Map(formsOf(entry));
  const theirs = new Map(formsOf(reference));
  const keys = (forms: ReadonlyMap<string, string>) => [...forms.keys()].sort().join();
  if (keys(own) !== formsAskedFor(row)) return [`${where}: other forms than its row asks for`];
  const shown = shownFields(fields);
  const used = new Set<string>();
  for (const [form, template] of own) {
    const at = form === '' ? where : `${where} (${form})`;
    try {
      for (const token of parseTemplate(template)) {
        if (token.kind === 'text') continue;
        const field = fields.find((candidate) => candidate.name === token.name);
        const isOptional = row.optional?.[token.name] !== undefined;
        used.add(token.name);
        if (
          field === undefined &&
          row.figures?.[token.name] === undefined &&
          shownSlot(fields, token.name) === undefined
        )
          problems.push(`${at}: names ${token.name}`);
        if (field !== undefined && !shown.includes(field)) problems.push(`${at}: shows ${token.name}`);
        if ((token.kind === 'optional') !== isOptional)
          problems.push(`${at}: ${token.name} is ${isOptional ? '' : 'not '}optional`);
      }
      const reference = theirs.get(form);
      if (reference !== undefined && showing(template) !== showing(reference)) {
        problems.push(`${at}: shows ${showing(template)} where the reference shows ${showing(reference)}`);
      }
    } catch (error) {
      problems.push(`${at}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  for (const name of shown.map((field) => field.name)) {
    if (!used.has(name)) problems.push(`${where}: never shows ${name}`);
  }
  return problems;
}

function frameProblems(vocabulary: RuleVocabulary): readonly string[] {
  const problems: string[] = [];
  for (const group of Object.keys(EXPECTED) as Group[]) {
    const expected: Readonly<Record<string, readonly string[]>> = EXPECTED[group];
    const words: Readonly<Record<string, TemplateEntry>> | undefined = vocabulary[group];
    for (const [key, names] of Object.entries(expected)) {
      const entry = words?.[key];
      if (entry === undefined) problems.push(`${group}.${key}: missing`);
      for (const [form, template] of entry === undefined ? [] : formsOf(entry)) {
        const at = `${group}.${key}${form === '' ? '' : ` (${form})`}`;
        try {
          const found = [...new Set(placeholders(template))].sort().join(' ');
          if (found !== [...names].sort().join(' ')) problems.push(`${at}: names ${found || 'nothing'}`);
          if (parseTemplate(template).some((token) => token.kind === 'optional')) {
            problems.push(`${at}: has an optional part`);
          }
        } catch (error) {
          problems.push(`${at}: ${error instanceof Error ? error.message : String(error)}`);
        }
      }
    }
  }
  return problems;
}

/** What the equipment words show: the goods in an optional part, and a good's count. */
const EQUIPMENT_EXPECTED = { part: '[equipment]', counted: 'amount good' } as const;

/** The equipment words that show other fields than {@link EQUIPMENT_EXPECTED} names. */
function equipmentProblems(vocabulary: RuleVocabulary): readonly string[] {
  const problems: string[] = [];
  for (const [key, expected] of Object.entries(EQUIPMENT_EXPECTED)) {
    const template: string | undefined = Reflect.get(vocabulary.equipment ?? {}, key);
    if (template === undefined) {
      problems.push(`equipment.${key}: missing`);
      continue;
    }
    try {
      const found = showing(template);
      if (found !== expected) problems.push(`equipment.${key}: names ${found || 'nothing'}`);
    } catch (error) {
      problems.push(`equipment.${key}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  return problems;
}

/** The words of the sources that show other fields than their kind holds. */
function sourceProblems(vocabulary: RuleVocabulary): readonly string[] {
  return Object.entries(NUMBER_SOURCE_FIELDS).flatMap(([kind, fields]) => {
    const words = vocabulary.sources?.[kind as NumberSourceKind];
    if (words === undefined) return [`sources.${kind}: missing`];
    const expected = [SOURCE_SLOT, ...fields.map(({ name }) => name)].sort().join(' ');
    try {
      const found = showing(words.reads);
      return found === expected ? [] : [`sources.${kind}: names ${found || 'nothing'}`];
    } catch (error) {
      return [`sources.${kind}: ${error instanceof Error ? error.message : String(error)}`];
    }
  });
}

type PlanExpected = {
  readonly [G in keyof PlanVocabulary]: { readonly [K in keyof PlanVocabulary[G]]: readonly string[] };
};
const BAND = ['condition', 'min', 'max', 'weight'];
const SOLDIERS = [...BAND, 'area'];
/** The fields each plan template names, an optional part in brackets. */
const PLAN_EXPECTED: PlanExpected = {
  conditions: {
    always: [],
    timeSinceStart: ['seconds'],
    randomTimeSinceStart: ['minSeconds', 'maxSeconds'],
    timerCycle: ['delaySeconds', 'onSeconds', 'offSeconds'],
    combined: ['require', 'conditions'],
    delayedChange: ['delaySeconds', 'of'],
    stanceIs: ['from', 'to', 'stance'],
    someoneInArea: ['seat', 'area'],
    buildingInArea: ['seat', 'area', 'houseType'],
    seatMet: ['seer', 'seen'],
    seatDiedOut: ['seat'],
    soldierCount: ['seat', 'count'],
    signalRaised: ['signal'],
    seatAttacked: ['attacker', 'victim'],
    goodsAmount: ['seat', 'amount', 'good'],
    inhabitantCount: ['seat', 'count'],
    casualtyCount: ['seat', 'tally', 'count'],
    counterIs: ['counter', 'comparison', 'value'],
    forceInArea: ['area', 'atLeastPct'],
    seatDefenceless: ['seat'],
    enemyNearBuildings: ['range', 'seat'],
  },
  tasks: {
    defend: SOLDIERS,
    attack: [...SOLDIERS, 'rally', 'orders'],
    spawnPeople: ['condition', 'count', 'figure', 'point', '[into]'],
    setStance: ['condition', 'to', 'stance'],
    disband: ['condition'],
    setParts: ['condition', 'on', 'parts'],
    switchOnRule: ['condition', 'rule'],
    attackSeat: [...BAND, 'target', 'rally', 'orders'],
    patrol: [...BAND, 'route', 'orders', '[pauseSeconds]'],
    build: ['condition', 'count', 'houseType', 'area'],
    landing: [...SOLDIERS, 'rally', 'landAt', 'orders', '[vehicleType]'],
    manTowers: ['condition', 'archers'],
  },
  flags: {
    sticky: [],
    enemiesOnly: [],
    soldiersOnly: [],
    finishedOnly: [],
    raisedAtStart: [],
    once: [],
    inactive: [],
  },
  require: { all: [], any: [], not: [], either: [] },
  when: {
    lasting: ['condition'],
    once: ['condition'],
    alwaysLasting: [],
    alwaysOnce: [],
    each: ['condition'],
    never: [],
  },
  values: {
    condition: ['number'],
    always: [],
    never: [],
    missingCondition: [],
    otherPlayer: [],
    anyHouse: [],
    noSignal: [],
    noCap: [],
    ordersNone: [],
    ordersFlee: [],
    partsOn: [],
    partsOff: [],
    anyShip: [],
    fullCrew: [],
  },
  tallies: { peopleLost: [], soldiersLost: [], peopleKilled: [] },
  comparisons: { atLeast: [], atMost: [], equal: [] },
  parts: {
    collectResources: [],
    guideBuild: [],
    homeExpansion: [],
    houseBuild: [],
    military: [],
    roadBuild: [],
  },
};

/** The plan's templates that name other fields than their rows hold, by group, key and reading. */
function planProblems(vocabulary: RuleVocabulary): readonly string[] {
  const problems: string[] = [];
  for (const [group, keys] of Object.entries(PLAN_EXPECTED)) {
    const words: Readonly<Record<string, TemplateEntry>> | undefined = Reflect.get(
      vocabulary.plan ?? {},
      group,
    );
    for (const [key, names] of Object.entries(keys as Readonly<Record<string, readonly string[]>>)) {
      const entry = words?.[key];
      if (entry === undefined) problems.push(`plan.${group}.${key}: missing`);
      for (const [form, template] of entry === undefined ? [] : formsOf(entry)) {
        const at = `plan.${group}.${key}${form === '' ? '' : ` (${form})`}`;
        try {
          const found = showing(template);
          if (found !== [...names].sort().join(' ')) problems.push(`${at}: names ${found || 'nothing'}`);
        } catch (error) {
          problems.push(`${at}: ${error instanceof Error ? error.message : String(error)}`);
        }
      }
    }
  }
  return problems;
}

/**
 * What is wrong with one language's rule words: a template that does not parse, names a field its
 * opcode lacks, shows a flag or misses an optional part, or shows other fields than `reference` (the
 * English words) in the same form. A complete vocabulary returns nothing.
 */
export function vocabularyProblems(vocabulary: RuleVocabulary, reference: RuleVocabulary): readonly string[] {
  const goals = Object.entries(GOAL_FIELDS).flatMap(([kind, fields]) => {
    const key = kind as keyof typeof GOAL_FIELDS;
    return lineProblems(`goals.${kind}`, vocabulary.goals[key], reference.goals[key], fields, goalRow(key));
  });
  const negated = NEGATED_GOALS.flatMap((kind) =>
    lineProblems(
      `negated.${kind}`,
      vocabulary.negated[kind],
      reference.negated[kind],
      GOAL_FIELDS[kind],
      goalRow(kind),
    ),
  );
  const results = Object.entries(RESULT_FIELDS).flatMap(([kind, fields]) => {
    const key = kind as keyof typeof RESULT_FIELDS;
    return lineProblems(
      `results.${kind}`,
      vocabulary.results[key],
      reference.results[key],
      fields,
      resultRow(key),
    );
  });
  const shortcuts = Object.entries(SHORTCUT_ROWS).flatMap(([shortcut, { first }]) => {
    const key = shortcut as keyof typeof SHORTCUT_ROWS;
    const own = vocabulary.shortcuts[key];
    return lineProblems(
      `shortcuts.${shortcut}`,
      own,
      reference.shortcuts[key],
      RESULT_FIELDS[first],
      resultRow(first),
    );
  });
  return [
    ...goals,
    ...negated,
    ...results,
    ...shortcuts,
    ...frameProblems(vocabulary),
    ...equipmentProblems(vocabulary),
    ...sourceProblems(vocabulary),
    ...planProblems(vocabulary),
  ];
}
