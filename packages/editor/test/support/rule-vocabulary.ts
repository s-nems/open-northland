import { SCRIPT_EFFECTS, UI_CONTROLS } from '@open-northland/data';
import {
  ANIMAL_TRAITS,
  CHEST_CONTENTS,
  GOAL_FIELDS,
  type LineField,
  PERSON_TRAITS,
  RESULT_FIELDS,
} from '@open-northland/map-format';
import {
  type ActionKind,
  type ConditionKind,
  NEGATED_GOALS,
  RULE_CATEGORIES,
  SHORTCUT_ROWS,
} from '../../src/rules/catalogue.js';
import { goalRow, type RowView, resultRow } from '../../src/rules/rows.js';
import type { SentenceContext, SentenceNames } from '../../src/rules/sentences/values.js';
import type { CountForms, PlanVocabulary, RuleVocabulary } from '../../src/rules/sentences/vocabulary.js';
import { PEOPLE } from '../fixtures/people.js';
import { shownFields } from './vocabulary-problems.js';

type Entry = string | CountForms | Readonly<Record<string, string | CountForms>>;

/** `Op field={field} [ field={field}]`, each reading and plural form marked, so a test reads which
 *  template and which parts a line took. */
function templateOf(kind: string, fields: readonly LineField[], row: RowView): Entry {
  const part = (name: string) =>
    row.optional?.[name] === undefined ? ` ${name}={${name}}` : `[ ${name}={${name}}]`;
  const parts = shownFields(fields).map(({ name }) => part(name));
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
/** Each negated kind's template behind `not `, so a test reads that the line took it. */
const negated = Object.fromEntries(
  NEGATED_GOALS.map((kind) => [kind, templateOf(`not ${kind}`, GOAL_FIELDS[kind], goalRow(kind))]),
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
    always: 'always',
    timeSinceStart: 'time seconds={seconds}',
    randomTimeSinceStart: 'random time from={minSeconds} to={maxSeconds}',
    timerCycle: 'timer delay={delaySeconds} on={onSeconds} off={offSeconds}',
    combined: '{require}: {conditions}',
    delayedChange: {
      activation: 'delay={delaySeconds} after {of} came true',
      deactivation: 'delay={delaySeconds} after {of} ceased',
    },
    stanceIs: 'from={from} to={to} stance={stance}',
    someoneInArea: {
      seat: 'creature player={seat} area={area}',
      others: 'creature others={seat} area={area}',
    },
    buildingInArea: {
      seat: 'house player={seat} area={area} type={houseType}',
      others: 'house others={seat} area={area} type={houseType}',
    },
    seatMet: 'seer={seer} seen={seen}',
    seatDiedOut: 'dead player={seat}',
    soldierCount: 'soldiers player={seat} count={count}',
    signalRaised: 'signal={signal}',
    seatAttacked: 'attacked victim={victim} by={attacker}',
    goodsAmount: 'goods player={seat} amount={amount} good={good}',
    inhabitantCount: 'inhabitants player={seat} count={count}',
    casualtyCount: 'casualties player={seat} {tally} count={count}',
    counterIs: 'counter={counter} {comparison} value={value}',
    forceInArea: 'force area={area} pct={atLeastPct}',
    seatDefenceless: 'defenceless player={seat}',
    enemyNearBuildings: 'enemy near player={seat} range={range}',
  },
  tasks: {
    defend: '{condition}: defend area={area} min={min} max={max} weight={weight}',
    attack:
      '{condition}: attack area={area} min={min} max={max} weight={weight} rally={rally} stance={orders}',
    spawnPeople: '{condition}: create count={count} figure={figure} point={point}[ group={into}]',
    setStance: '{condition}: player={to} stance={stance}',
    disband: '{condition}: let go',
    setParts: '{condition}: parts {on} {parts}',
    switchOnRule: '{condition}: rule={rule}',
    attackSeat:
      '{condition}: attack player={target} min={min} max={max} weight={weight} rally={rally} stance={orders}',
    patrol:
      '{condition}: patrol route={route} min={min} max={max} weight={weight} stance={orders}[ pause={pauseSeconds}]',
    build: '{condition}: build count={count} type={houseType} area={area}',
    landing:
      '{condition}: land area={area} min={min} max={max} weight={weight} rally={rally}[ ship={vehicleType}] shore={landAt} stance={orders}',
    manTowers: '{condition}: man towers archers={archers}',
  },
  flags: {
    sticky: ' +sticky',
    enemiesOnly: ' +enemies',
    soldiersOnly: ' +soldiers',
    finishedOnly: ' +finished',
    raisedAtStart: ' +raised',
    once: ' +once',
    inactive: ' +off',
  },
  require: { all: 'all of', any: 'any of', not: 'not', either: 'either of' },
  when: {
    lasting: 'while {condition}',
    once: 'when {condition}',
    alwaysLasting: 'all match',
    alwaysOnce: 'at once',
    each: 'each time {condition}',
    never: 'never',
  },
  values: {
    condition: 'condition {number}',
    always: 'always',
    never: 'never',
    missingCondition: 'no such condition',
    otherPlayer: 'another player',
    anyHouse: 'any building',
    noSignal: 'no signal',
    noCap: 'any',
    ordersNone: 'no stance',
    ordersFlee: 'flee',
    partsOn: 'on',
    partsOff: 'off',
    anyShip: 'any ship',
    fullCrew: 'every post',
  },
  tallies: { peopleLost: 'people lost', soldiersLost: 'soldiers lost', peopleKilled: 'people killed' },
  comparisons: { atLeast: '>=', atMost: '<=', equal: '==' },
  parts: {
    collectResources: 'gathering',
    guideBuild: 'signposts',
    homeExpansion: 'families',
    houseBuild: 'building',
    military: 'army',
    roadBuild: 'roads',
  },
};

const named = (keys: readonly string[]) => Object.fromEntries(keys.map((key) => [key, key.toLowerCase()]));

/** Words for every template of the catalogue, in a test's own shape. */
export function testVocabulary(): RuleVocabulary {
  const words = {
    goals,
    negated,
    results,
    shortcuts,
    time: {
      afterStart: 'after {seconds} of play',
      every: 'every {seconds}',
      pause: 'and at most every {seconds}',
      notYet: 'before {seconds} of play',
    },
    rule: {
      all: 'When {conditions}: {actions}. {ending}',
      any: 'When {conditions}: {actions}. {ending}',
      half: 'When half of: {conditions}; then {actions}. {ending}',
      none: 'When none of: {conditions}; then {actions}. {ending}',
      notSo: 'When not so: {conditions}: {actions}. {ending}',
      notCondition: 'not so: {condition}',
      atStart: 'At start: {actions}. {ending}',
      onSwitch: 'On switch: {actions}. {ending}',
      afterTime: 'After {time}: {actions}. {ending}',
      afterTimeWhen: 'After {time}, when {conditions}: {actions}. {ending}',
      every: 'Every {time}: {actions}. {ending}',
      everyWhen: 'Every {time}, when {conditions}: {actions}. {ending}',
      pause: '{conditions}, at most every {time}',
      never: 'Never: {actions}.',
      empty: 'Nothing yet.',
      divider: 'A divider.',
      forSeats: 'Repeated for players {seats}:',
    },
    short: { none: 'none of: {conditions}', notSo: 'not so: {conditions}' },
    joiners: { and: ' and ', or: ' or ', list: '; ', next: ', then ' },
    sources: {
      counter: { name: 'counter', as: 'the counter', reads: '{source} {counter}' },
      people: { name: 'people', as: 'the people', reads: '{source} {seat} {area}' },
      soldiers: { name: 'soldiers', as: 'the soldiers', reads: '{source} {seat} {area}' },
      civilians: { name: 'civilians', as: 'the civilians', reads: '{source} {seat} {area}' },
      peopleLost: { name: 'people lost', as: 'the people lost', reads: '{source} {seat}' },
      soldiersLost: { name: 'soldiers lost', as: 'the soldiers lost', reads: '{source} {seat}' },
      peopleKilled: { name: 'people killed', as: 'the people killed', reads: '{source} {seat}' },
      goods: { name: 'goods', as: 'the goods', reads: '{source} {seat} {area} {good}' },
      buildings: { name: 'buildings', as: 'the buildings', reads: '{source} {seat} {area} {houseType}' },
      vehicles: { name: 'vehicles', as: 'the vehicles', reads: '{source} {seat} {area} {vehicleType}' },
      animals: { name: 'animals', as: 'the animals', reads: '{source} {seat} {area} {species}' },
      group: { name: 'group', as: 'the group', reads: '{source} {group}' },
    },
    equipment: { part: '[ equipment={equipment}]', counted: '{amount}x{good}' },
    endings: { once: 'Once.', repeat: 'Repeat.', repeatUnpaced: 'Repeat every {time}.' },
    values: {
      seat: '{number} ({name})',
      wild: 'wild',
      every: 'every player',
      thisSeat: 'of this rule',
      ownUnits: 'their own',
      enemyUnits: 'their enemies',
      quoted: '"{text}"',
      untaggedPeople: '{number} (untagged people)',
      untaggedVehicles: '{number} (untagged vehicles)',
      untaggedBuildings: '{number} (untagged buildings)',
      untaggedAnimals: '{number} (untagged animals)',
      noGroup: '{number} (no group)',
      ownGroups: 'their groups',
      ofPeople: '{figure} of {people}',
      monsterForm: '{monster} as {form}',
      female: '{figure}, girl',
      male: '{figure}, boy',
      point: '{x}, {y}',
      area: '{x}, {y} (range {range})',
      square: '{x}, {y} (range {range})',
      route: '{x}, {y} to {toX}, {toY}',
      hexes: { one: '{count} hex', few: '{count} hexes (few)', many: '{count} hexes' },
      minutes: '{minutes} min',
      seconds: '{seconds} s',
      minutesSeconds: '{minutes} min {seconds} s',
      limit: 'up to {count}',
      all: 'all',
      sightRange: {
        one: 'at most {count} hex',
        few: 'at most {count} hexes (few)',
        many: 'at most {count} hexes',
      },
      normalSight: 'normal',
      rule: '#{number}',
      namedRule: '#{number} {name}',
      numbered: 'no. {number}',
      sharedNumbered: 'shared no. {number}',
      density: '{percent}%',
      tint: '{colour}',
      noTint: 'no tint',
      ownLook: 'own look',
      ownForm: 'own form',
      emptyChest: 'an empty chest',
      following: 'where {group} is',
      wholeMap: 'the whole map',
      everywhere: 'everywhere',
      mapMusic: 'the map music',
      campaignMap: '{mission} of {campaign}',
      noText: '(no text)',
      list: ', ',
      otherTraits: 'other ({mask})',
      none: 'none',
    },
    traits: named([...Object.keys(PERSON_TRAITS), 'guard', 'storyCharacter']),
    animalTraits: named(Object.keys(ANIMAL_TRAITS)),
    chests: named(Object.keys(CHEST_CONTENTS)),
    controls: named(UI_CONTROLS),
    effects: named(SCRIPT_EFFECTS),
    categories: Object.fromEntries(RULE_CATEGORIES.map((category) => [category, `category ${category}`])),
    examples: named([
      'point',
      'area',
      'square',
      'route',
      'people',
      'vehicles',
      'buildings',
      'animals',
      'rule',
      'tribute',
      'button',
      'question',
      'questionAnswer',
      'signal',
      'counter',
      'page',
      'text',
      'subMap',
      'recording',
      'film',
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

/** A small map: seat 2 red Viking, seat 3 yellow Frank; point p1 „Beach”, area a1, square sq1 and
 *  route rt1 unnamed. */
export function testNames(overrides: Partial<SentenceNames> = {}): SentenceNames {
  return {
    seatName: (seat) => ({ 2: 'red', 3: 'yellow' })[seat],
    seatTribe: (seat) => ({ 2: 'viking', 3: 'frank' })[seat],
    people: PEOPLE,
    content: (kind, name) => `${kind}:${name}`,
    stance: (stance) => stance,
    sound: (sound) => (sound === 'openWoodenChest' ? 'Magic Horn' : undefined),
    recording: (id) => (id === 'aaaaaaaaaaaaaaaa' ? 'Fanfare' : undefined),
    film: (id) => (id === 'bbbbbbbbbbbbbbbb' ? 'Raid' : undefined),
    music: (piece) => `music:${piece}`,
    chestType: (contents, object) =>
      contents === 'empty' ? undefined : `${contents} in ${object ?? 'a chest'}`,
    clothing: (recipes) => `look:${recipes.join('+')}`,
    place: (id) =>
      ({
        p1: { id: 'p1', kind: 'point', hx: 64, hy: 40, label: 'Beach' },
        a1: { id: 'a1', kind: 'area', hx: 120, hy: 88, range: 3 },
        sq1: { id: 'sq1', kind: 'square', hx: 10, hy: 12, range: 1 },
        rt1: {
          id: 'rt1',
          kind: 'route',
          nodes: [
            { hx: 4, hy: 6 },
            { hx: 9, hy: 3 },
            { hx: 30, hy: 22 },
          ],
        },
      })[id] as never,
    group: (id) =>
      ({
        gp200: { id: 'gp200', kind: 'people', label: 'Wave' },
        gv60: { id: 'gv60', kind: 'vehicles' },
      })[id] as never,
    rule: (id) => (id === 'r1' ? { label: 'Wave 2', number: 41 } : id === 'r2' ? { number: 7 } : undefined),
    tribute: () => ({ number: 3 }),
    button: () => ({ label: 'Help', number: 1 }),
    question: () => ({ label: 'Druid', number: 1, answers: ['Swords', undefined] }),
    signal: () => ({ label: 'Attack', number: 12 }),
    counter: () => ({ label: 'Waves', number: 1 }),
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
