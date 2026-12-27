import { FIGHT_EXPERIENCE_FULL, SOLDIER_PROFESSION } from '@open-northland/data';
import {
  type ActionLine,
  type ConditionLine,
  GOAL_FIELDS,
  type Group,
  idNumber,
  type LineField,
  type LineValue,
  numberedGroup,
  type Place,
  RESULT_FIELDS,
  SEAT_VALUES,
} from '@open-northland/map-format';
import { type CatalogueEntry, SEAT_TRIBE, SHORTCUT_ROWS } from '../catalogue.js';
import { goalRow, type RowView, resultRow } from '../rows.js';
import { blankGoal, blankResult } from '../script/blank.js';
import { entryWrites } from '../script/shortcuts.js';
import { goalSentence, resultSentence, shortcutSentence } from './line.js';
import type { Sentence } from './sentence.js';
import type { SentenceContext, SentenceNames } from './values.js';

type TypedLine = ConditionLine | ActionLine;
type GroupKind = Group['kind'];

/** The example's place and group of each kind, by id. */
const POINT = 'p1';
const AREA = 'a1';
const SQUARE = 'sq1';
const ROUTE = 'rt1';
/** The example's film, an asset id of the map's form. */
const EXAMPLE_FILM = '0123456789abcdef';
const GROUPS = {
  people: 'gp1',
  vehicles: 'gv1',
  buildings: 'gb1',
  animals: 'gb2',
} as const satisfies Readonly<Record<GroupKind, string>>;

// Editor design values: what a picker entry's one filled example puts in each kind of
// field. Content values are names of the game's own data; the map's things are the example's own.
const EXAMPLE_VALUES = {
  seat: 2,
  wildSeat: 2,
  everySeat: 2,
  countedSeat: 2,
  /** The seat's own tribe; a tribe field a line requires names a species instead. */
  tribe: 'viking',
  /** A swordsman of the seat's own people. */
  figure: { profession: SOLDIER_PROFESSION, weapon: 'sword_short' },
  identity: { profession: SOLDIER_PROFESSION, weapon: 'sword_short' },
  vehicleType: 'ship_small',
  good: 'wood',
  houseType: 'barracks',
  building: 'barracks',
  buildingSet: 'viking',
  buildingVariant: undefined,
  buildingStage: 0,
  landscape: 'pine 01',
  point: POINT,
  pointOrClear: POINT,
  pointOrAnywhere: POINT,
  pointOrEverywhere: POINT,
  area: AREA,
  areaOrWholeMap: AREA,
  square: SQUARE,
  route: ROUTE,
  pointOrRoute: POINT,
  routeEnd: 'stay',
  movedPlace: POINT,
  range: 6,
  seconds: 600,
  minSeconds: 120,
  people: GROUPS.people,
  vehicles: GROUPS.vehicles,
  buildings: GROUPS.buildings,
  animals: GROUPS.animals,
  newPeople: GROUPS.people,
  newPeopleOrKeep: GROUPS.people,
  newVehicles: GROUPS.vehicles,
  newVehiclesOrKeep: GROUPS.vehicles,
  newBuildings: GROUPS.buildings,
  newBuildingsOrKeep: GROUPS.buildings,
  newAnimals: GROUPS.animals,
  buildingsOrNone: GROUPS.buildings,
  // A field of several kinds of group holds one of its first kind (`exampleValue`).
  group: GROUPS.people,
  namedGroup: GROUPS.people,
  rule: 'r1',
  rules: ['r1', 'r2'],
  counter: 'ct1',
  counterValue: 3,
  counterComparison: 'atLeast',
  counterOperation: 'add',
  healthComparison: 'atMost',
  memberQuantifier: 'some',
  chance: 25,
  healthShare: 50,
  share: 10,
  darkness: 40,
  hitpointUnit: 'points',
  fishCount: 30,
  text: 't1',
  textOrNone: 't1',
  page: 'pg1',
  tribute: 'tr1',
  button: 'bt1',
  question: 'q1',
  questionAnswer: 1,
  signal: 'sg1',
  map: 's1',
  separateMap: { campaign: 2, mission: 5 },
  stance: 'enemy',
  palettes: ['ghost'],
  personTraits: ['invulnerable'],
  animalTraits: ['neverBreeds'],
  chestContents: ['goods'],
  buildingTrait: 'indestructible',
  flag: true,
  weather: 'rain',
  casualtyTally: 'peopleLost',
  casualtySince: 'start',
  musicPlay: 'loop',
  markerStyle: 'plain',
  removalObjects: 'all',
  integer: 8,
  count: 8,
  sourcedCount: 8,
  atLeastOne: 8,
  limit: 8,
  sightRange: 2,
  density: 800,
  landscapeSize: 8,
  marker: 3,
  infoLine: 0,
  sound: 'horn',
  music: 'cultureViking',
  uiControl: 'buildMenu',
  effect: 'frost',
  effectShare: 50,
  mapFilm: EXAMPLE_FILM,
  film: 0,
  overlay: 1,
  tint: '#675e57',
  animalAge: 'adult',
  chestType: 'smallHealingPotion',
  personHitpoints: 800,
  personScale: 150,
  fightPoints: FIGHT_EXPERIENCE_FULL,
  speciesForm: 'wolves',
} as const satisfies Readonly<Record<LineValue, unknown>>;
const EXAMPLE_SPECIES = 'wolves';
/** Fields the example fills otherwise than by their kind: a level the game counts. */
const FIELD_EXAMPLES: Readonly<Record<string, unknown>> = { level: 1 };
/** The seat every seat of a line after its first names, so a line of two seats reads two players. */
const SECOND_SEAT = 0;

/** The example's value of a required field. */
function exampleValue({ name, value, groups }: LineField): unknown {
  if (value === 'tribe') return EXAMPLE_SPECIES;
  const [first] = groups ?? [];
  if (first !== undefined) return GROUPS[first];
  if (Object.hasOwn(FIELD_EXAMPLES, name)) return FIELD_EXAMPLES[name];
  return EXAMPLE_VALUES[value];
}

/** `blank` with every required field filled, a seat after the first apart from it, and a tribe beside
 *  a seat at the seat's own tribe, which the sentence hides; every other optional part stays at rest. */
function exampleLine<Line extends TypedLine>(blank: Line, fields: readonly LineField[], row: RowView): Line {
  const filled: Record<string, unknown> = { ...blank };
  let seated = false;
  for (const field of fields) {
    // A field the line may leave out stays out.
    if (field.optional === true || 'default' in field) continue;
    const neutral = row.optional?.[field.name];
    if (neutral === undefined) {
      const seat = SEAT_VALUES.has(field.value);
      filled[field.name] = seat && seated ? SECOND_SEAT : exampleValue(field);
      seated ||= seat;
    } else if (neutral === SEAT_TRIBE) filled[field.name] = EXAMPLE_VALUES.tribe;
  }
  // Each field holds a value of its own kind.
  return filled as Line;
}

/** The names of the example's things in the vocabulary's language; content names are the game's. */
function exampleNames(context: SentenceContext): SentenceNames {
  const labels = context.vocabulary.examples;
  const place = (id: string): Place | undefined => {
    const at = { hx: 0, hy: 0 };
    if (id === POINT) return { id: POINT, kind: 'point', ...at, label: labels.point };
    if (id === AREA)
      return { id: AREA, kind: 'area', ...at, range: EXAMPLE_VALUES.range, label: labels.area };
    if (id === SQUARE)
      return { id: SQUARE, kind: 'square', ...at, range: EXAMPLE_VALUES.range, label: labels.square };
    if (id === ROUTE) return { id: ROUTE, kind: 'route', nodes: [at, at], label: labels.route };
    return undefined;
  };
  const group = (id: string): Group | undefined => {
    const kind = (Object.keys(GROUPS) as GroupKind[]).find((each) => GROUPS[each] === id);
    return kind === undefined
      ? undefined
      : { ...numberedGroup(kind, idNumber(GROUPS[kind])), label: labels[kind] };
  };
  const { content, stance, sound, music, chestType, clothing } = context.names;
  return {
    content,
    stance,
    sound,
    music,
    recording: () => labels.recording,
    film: () => labels.film,
    chestType,
    clothing,
    seatName: () => undefined,
    seatTribe: () => EXAMPLE_VALUES.tribe,
    people: context.names.people,
    place,
    group,
    rule: () => ({ label: labels.rule, number: 1 }),
    tribute: () => ({ label: labels.tribute, number: 0 }),
    button: () => ({ label: labels.button, number: 1 }),
    question: () => ({ label: labels.question, number: 1, answers: [labels.questionAnswer] }),
    signal: () => ({ label: labels.signal, number: 0 }),
    counter: () => ({ label: labels.counter, number: 1 }),
    page: () => labels.page,
    subMap: () => labels.subMap,
    text: () => labels.text,
  };
}

/** A picker entry as one filled example of what it writes ({@link entryWrites}): „gracz 2 dostaje: 8 ×
 *  Miecznik w punkcie „Plaża””. The people entry's example gives a count, as its line reads once
 *  counted. */
export function entryExample(entry: CatalogueEntry, context: SentenceContext): Sentence {
  const example = { ...context, names: exampleNames(context) };
  const writes = entryWrites(entry);
  switch (writes.writes) {
    case 'condition':
      return goalSentence(
        exampleLine(blankGoal(writes.kind), GOAL_FIELDS[writes.kind], goalRow(writes.kind)),
        example,
      );
    case 'action': {
      const kind = entry.table === 'results' ? entry.kind : writes.kind;
      return resultSentence(exampleLine(blankResult(kind), RESULT_FIELDS[kind], resultRow(kind)), example);
    }
    case 'shortcut': {
      const { first } = SHORTCUT_ROWS[writes.shortcut];
      const line = exampleLine(blankResult(first), RESULT_FIELDS[first], resultRow(first));
      return shortcutSentence(writes.shortcut, line, example);
    }
  }
}
