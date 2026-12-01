import { ANIMAL_FLAG, MISSION_BEHAVIOUR, MISSION_CHEST_KINDS } from '@open-northland/data';
import { GOAL_FIELDS, type LineField, RESULT_FIELDS } from '@open-northland/data/map-format';
import {
  type ActionKind,
  type ConditionKind,
  RULE_CATEGORIES,
  SHORTCUT_ROWS,
} from '../../src/rules/catalogue.js';
import { shownFields } from '../../src/rules/sentences/check.js';
import { goalRow, type RowView, resultRow } from '../../src/rules/sentences/line.js';
import type { SentenceContext, SentenceNames } from '../../src/rules/sentences/values.js';
import type { CountForms, PlanVocabulary, RuleVocabulary } from '../../src/rules/sentences/vocabulary.js';

type Entry = string | CountForms | Readonly<Record<string, string | CountForms>>;

/** `Op field={field} [ field={field}]`, each reading and plural form marked, so a test reads which
 *  template and which parts a line took. */
function templateOf(kind: string, fields: readonly LineField[], row: RowView): Entry {
  const parts = shownFields(fields).map(({ name }) =>
    row.optional?.[name] === undefined ? ` ${name}={${name}}` : `[ ${name}={${name}}]`,
  );
  const figures = Object.keys(row.figures ?? {}).map((name) => ` ${name}={${name}}`);
  const base = `${kind}${parts.join('')}${figures.join('')}`;
  const forms = (text: string): string | CountForms =>
    row.counted === undefined ? text : { one: `${text} (one)`, few: `${text} (few)`, many: `${text} (many)` };
  if (row.readings === undefined) return forms(base);
  return Object.fromEntries(row.readings.names.map((reading) => [reading, forms(`${base} (${reading})`)]));
}

const goals = Object.fromEntries(
  Object.entries(GOAL_FIELDS).map(([kind, fields]) => [
    kind,
    templateOf(kind, fields, goalRow(kind as ConditionKind)),
  ]),
);
const results = Object.fromEntries(
  Object.entries(RESULT_FIELDS).map(([kind, fields]) => [
    kind,
    templateOf(kind, fields, resultRow(kind as ActionKind)),
  ]),
);
const shortcuts = Object.fromEntries(
  Object.entries(SHORTCUT_ROWS).map(([shortcut, { first }]) => [
    shortcut,
    templateOf(shortcut, RESULT_FIELDS[first], resultRow(first)),
  ]),
);

/** The plan's words, each template naming its fields as `field={field}`. */
const PLAN_WORDS: PlanVocabulary = {
  conditions: {
    true: 'always',
    onTime: 'time seconds={seconds}',
    onTimer: 'timer delay={delaySeconds} on={activeSeconds} off={inactiveSeconds}',
    onConditions: '{mode}: {slots}',
    onConditionChangeDelayed: {
      activation: 'delay={delaySeconds} after {source} came true',
      deactivation: 'delay={delaySeconds} after {source} ceased',
    },
    onDiplomacyChange: 'from={from} to={to} stance={stance}',
    onCreatureInRange: {
      seat: 'creature player={player} area={area}',
      any: 'creature any={player} area={area}',
    },
    onHouseInRange: {
      seat: 'house player={player} area={area} type={houseType}',
      any: 'house any={player} area={area} type={houseType}',
    },
    onPlayerSeen: 'seer={seer} seen={seen}',
    onPlayerDead: 'dead player={player}',
    onNumberOfSoldiers: 'soldiers player={player} count={count}',
    onExternal: 'signal={signal}',
  },
  tasks: {
    defend: '{condition}: defend area={area} min={min} max={max} weight={weight}',
    attack:
      '{condition}: attack area={area} min={min} max={max} weight={weight} rally={rally} stance={soldierStance}',
    createCreatures:
      '{condition}: create count={count} job={job} point={point}[ tribe={tribe}][ group={group}]',
    changeDiplomacy: '{condition}: player={player} stance={stance}',
    selfDestroyPlayer: '{condition}: let go',
  },
  flags: {
    sticky: ' +sticky',
    enemiesOnly: ' +enemies',
    soldiersOnly: ' +soldiers',
    finishedOnly: ' +finished',
    raised: ' +raised',
    once: ' +once',
    inactive: ' +off',
  },
  modes: { all: 'all of', any: 'any of', not: 'not', either: 'either of', never: 'never' },
  when: {
    lasting: 'while {condition}',
    once: 'when {condition}',
    alwaysLasting: 'all match',
    alwaysOnce: 'at once',
    never: 'never',
  },
  values: {
    condition: 'condition {number}',
    always: 'always',
    never: 'never',
    missingCondition: 'no such condition',
    anyPlayer: 'another player',
    anyHouse: 'any building',
    noSignal: 'no signal',
    noCap: 'any',
    stanceNone: 'no stance',
    stanceFlee: 'flee',
  },
};

const named = (keys: readonly string[]) => Object.fromEntries(keys.map((key) => [key, key.toLowerCase()]));

/** Words for every template of the catalogue, in a test's own shape. */
export function testVocabulary(): RuleVocabulary {
  const words = {
    goals,
    results,
    shortcuts,
    time: {
      afterStart: 'after {seconds} of play',
      every: 'every {seconds}',
      pause: 'and at most every {seconds}',
    },
    rule: {
      all: 'When {conditions}: {actions}. {ending}',
      any: 'When {conditions}: {actions}. {ending}',
      half: 'When half of: {conditions}; then {actions}. {ending}',
      none: 'When none of: {conditions}; then {actions}. {ending}',
      atStart: 'At start: {actions}. {ending}',
      onSwitch: 'On switch: {actions}. {ending}',
      afterTime: 'After {time}: {actions}. {ending}',
      afterTimeWhen: 'After {time}, when {conditions}: {actions}. {ending}',
      every: 'Every {time}: {actions}. {ending}',
      everyWhen: 'Every {time}, when {conditions}: {actions}. {ending}',
      pause: '{conditions}, at most every {time}',
      never: 'Never: {actions}.',
      empty: 'Nothing yet.',
    },
    joiners: { and: ' and ', or: ' or ', list: '; ', next: ', then ' },
    equipment: { part: '[ equipment={equipment}]', counted: '{amount}x{good}' },
    endings: { once: 'Once.', repeat: 'Repeat.', repeatUnpaced: 'Repeat every {time}.' },
    values: {
      seat: '{number} ({name})',
      wild: 'wild',
      every: 'every player',
      quoted: '"{text}"',
      untagged: '{number} (untagged)',
      noGroup: '{number} (no group)',
      point: '{x}, {y}',
      area: '{x}, {y} (range {range})',
      square: '{x}, {y} (half {half})',
      hexes: { one: '{count} hex', few: '{count} hexes (few)', many: '{count} hexes' },
      minutes: '{minutes} min',
      seconds: '{seconds} s',
      minutesSeconds: '{minutes} min {seconds} s',
      limit: 'up to {count}',
      all: 'all',
      rule: '#{number}',
      numbered: 'no. {number}',
      density: '{percent}%',
      tint: 'tint {index}',
      noTint: 'no tint',
      campaignMap: '{mission} of {campaign}',
      noText: '(no text)',
      list: ', ',
      otherTraits: 'other ({mask})',
      none: 'none',
    },
    traits: named([...Object.keys(MISSION_BEHAVIOUR), 'guard', 'storyCharacter']),
    animalTraits: named(Object.keys(ANIMAL_FLAG)),
    chests: named(Object.keys(MISSION_CHEST_KINDS)),
    categories: Object.fromEntries(RULE_CATEGORIES.map((category) => [category, `category ${category}`])),
    examples: named([
      'point',
      'area',
      'square',
      'people',
      'vehicles',
      'buildings',
      'animals',
      'rule',
      'tribute',
      'signal',
      'page',
      'text',
      'subMap',
    ]),
    plan: PLAN_WORDS,
    search: {
      kindWords: 'condition action',
      goals: { timePassed: 'minutes' },
      results: { teleportPeople: 'beam' },
    },
  };
  // The tables built every opcode, reading and plural form the rows ask for.
  return words as unknown as RuleVocabulary;
}

const PLURAL_RULES = new Intl.PluralRules('pl');

/** Polish plural forms, so a test sees one, few and many apart. */
export function polishPlural(count: number, forms: CountForms): string {
  const category = PLURAL_RULES.select(count);
  return category === 'one' ? forms.one : category === 'few' ? forms.few : forms.many;
}

/** A small map: seat 2 red Viking, seat 3 yellow Frank; point p1 „Beach”, area a1 unnamed. */
export function testNames(overrides: Partial<SentenceNames> = {}): SentenceNames {
  return {
    seatName: (seat) => ({ 2: 'red', 3: 'yellow' })[seat],
    seatTribe: (seat) => ({ 2: 'viking', 3: 'frank' })[seat],
    content: (kind, name) => `${kind}:${name}`,
    building: (house, level) => `${house} L${level ?? '?'}`,
    stance: (stance) => stance,
    sound: (id) => (id === 56 ? 'Magic Horn' : undefined),
    place: (id) =>
      ({
        p1: { id: 'p1', kind: 'point', hx: 64, hy: 40, label: 'Beach' },
        a1: { id: 'a1', kind: 'area', hx: 120, hy: 88, range: 3 },
        sq1: { id: 'sq1', kind: 'square', hx: 10, hy: 12, half: 1 },
      })[id] as never,
    group: (id) =>
      ({
        g1: { id: 'g1', kind: 'people', number: 301, label: 'Wave' },
        g2: { id: 'g2', kind: 'vehicles', number: 60 },
      })[id] as never,
    rule: (id) => (id === 'r1' ? { label: 'Wave 2', number: 41 } : id === 'r2' ? { number: 7 } : undefined),
    tribute: () => ({ number: 3 }),
    signal: () => ({ label: 'Attack', number: 12 }),
    page: () => 'Opening',
    subMap: () => 'Cave',
    text: (id) => (id === 't1' ? 'Hello' : undefined),
    ...overrides,
  };
}

export const CHECK_SECONDS = 3;

export function testContext(vocabulary: RuleVocabulary = testVocabulary()): SentenceContext {
  return { vocabulary, names: testNames(), plural: polishPlural, checkSeconds: CHECK_SECONDS };
}
