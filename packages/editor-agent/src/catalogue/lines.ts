import { MISSION_SPAWN_HUMANS, MISSION_TRIBUTE_GOODS } from '@open-northland/data';
import {
  type ActionKind,
  blankGoal,
  blankResult,
  type ConditionKind,
  entryFacts,
  goalSentence,
  originalNames,
  type RuleVocabulary,
  resultSentence,
  type SentenceContext,
  type Shortcut,
  type SlotLine,
  slotPick,
} from '@open-northland/editor/rules';
import {
  type ActionLine,
  type ConditionLine,
  GOAL_FIELDS,
  type LineField,
  type LineValue,
  type MapContentNames,
  RESULT_FIELDS,
  storedIn,
} from '@open-northland/map-format';
import type { CatalogueEntry } from './entry.js';
import { optionalFields, templateText } from './template.js';
import { valueKey } from './values.js';

type Table = 'goals' | 'results';
type TypedLine = ConditionLine | ActionLine;

/** The legend key of the signature notation every line kind uses. */
export const FIELDS_KEY = 'fields';
export const FIELDS_LEGEND =
  'fields: "name: type" must be written; "name?: type = v" is optional, v is its neutral value. "the seat\'s tribe" is the tribe of the seat the line names; beside "wild" write the tribe. Write every line as {"kind": ..., fields}; null is never a valid value.';

/** What an optional tribe beside a seat holds at rest. */
export const SEAT_TRIBE_TEXT = "the seat's tribe";

/** When the game counts a seat out, which seatDefeated and the eliminate ending wait for. */
export const SEAT_OUT =
  'Holds once the seat is out: the game puts out a seat in the match left without a living grown man (a soldier counts; women, children and buildings do not), checking after the first minute and then about every ten seconds, and a seat that gives up. A seat out of the match from the start (closed, or left empty in the lobby) or one that never dies (neverDies) never holds it.';

/** Facts of a kind no field type carries: caps of the game and what a line does beyond its sentence. */
const KIND_NOTES: { readonly [K in ConditionKind | ActionKind]?: string } = {
  spawnPeople: `Places at most ${MISSION_SPAWN_HUMANS} people per line.`,
  spawnPerson: 'Places one person; spawnPeople places a count.',
  randomTimePassed:
    'Draws whole seconds from half of seconds, rounded down, to just under seconds; under 2 seconds it holds at once.',
  addTributeGoods: `A tribute asks at most ${MISSION_TRIBUTE_GOODS} goods; a further one does nothing.`,
  showPage: "Ends the rule pass once the rest of its rule's actions ran.",
  switchOffAllRules: 'Switches every rule off, its own included; the rest of its actions still run.',
  travelToMap: 'Acts once the rule pass is over; an end beats a start.',
  returnToMainMap: 'Acts once the rule pass is over.',
  winMatch: 'Decides the seat for good. See concepts "ending" for the default ending it turns off.',
  loseMatch: 'Decides the seat for good. See concepts "ending" for the default ending it turns off.',
  timePassed:
    'Counts from when its rule was switched on, so it is game time only in a rule active from the start. N seconds after the map starts: a rule with "active": true and timePassed N that nothing switches on again.',
  sendPeople:
    'Soldiers march as on an attack order and fight the enemies they meet; see concepts "fighting".',
  peopleGone: 'Holds while the group has no living member, also before anyone joined it.',
  vehiclesGone: 'Holds while the group has no vehicle left, also before any joined it.',
  buildingsGone: 'Holds while the group has no building left, also before any joined it.',
  animalsGone: 'Holds while the group has no living animal, also before any joined it.',
  seatDefeated: SEAT_OUT,
};

const OWNER = 'the seat that owns what the line places.';
const RECEIVER = 'the seat that receives them.';
const SCREEN = 'the seat whose screen shows the line ("every" for all).';

/** What a field means in a kind where its name alone does not say it. */
const FIELD_NOTES: { readonly [K in ConditionKind | ActionKind]?: Readonly<Record<string, string>> } = {
  spawnPerson: { seat: OWNER },
  spawnPeople: { seat: OWNER },
  spawnVehicle: { seat: OWNER },
  spawnBuilding: { seat: OWNER },
  spawnAnimal: { seat: 'the owner of the animal; "wild" for a wild one.' },
  transferPeople: { seat: RECEIVER },
  transferVehicles: { seat: RECEIVER },
  transferBuildings: { seat: RECEIVER },
  setSignal: { seat: "the seat whose plan's signalRaised conditions read it." },
  clearInfoLine: { seat: SCREEN },
  showInfoText: { seat: SCREEN },
  showInfoGoodsAmountInArea: { seat: SCREEN },
  showInfoBuildingCountInArea: { seat: SCREEN },
  showInfoPersonCountInArea: { seat: SCREEN },
  showInfoSoldierCountInArea: { seat: SCREEN },
  showInfoAnimalCountInArea: { seat: SCREEN },
};

/** What field `field` means in line kind `kind`, where the catalogue notes it. */
export function fieldNote(kind: string, field: string): string | undefined {
  const notes: Readonly<Record<string, Readonly<Record<string, string>>>> = FIELD_NOTES;
  return notes[kind]?.[field];
}

/** The seat an example names first, and the one a second seat field names. */
export const EXAMPLE_SEAT = 2;
export const OTHER_SEAT = 0;
/** Fields that name a second seat beside the line's first. */
const SECOND_SEATS: ReadonlySet<string> = new Set(['to', 'b', 'seen', 'partner', 'victim']);
/** The level an example building or level change names. */
const EXAMPLE_LEVEL = 1;
const EXAMPLE_COUNT = 8;
const EXAMPLE_RANGE = 6;
const EXAMPLE_SECONDS = 600;
const EXAMPLE_DENSITY = 800;
const EXAMPLE_MARKER = 3;
const EXAMPLE_INFO_LINE = 0;
/** What an example names where the data pack has no landscape object. */
const ANY_OBJECT = 'object';

/** Example content names, each used where the data pack has it. */
const PREFERRED = {
  tribe: 'viking',
  species: 'wolves',
  job: 'soldier_sword_short',
  vehicleType: 'ship_small',
  good: 'wood',
  houseType: 'barracks',
  house: 'viking barracks',
} as const;

const pick = (names: readonly string[], preferred: string): string =>
  names.includes(preferred) ? preferred : (names[0] ?? preferred);

/** What an example writes in a field of each value type, content names from the data pack. */
export function exampleValues(names: MapContentNames): { readonly [V in LineValue]: unknown } {
  return {
    seat: EXAMPLE_SEAT,
    wildSeat: EXAMPLE_SEAT,
    everySeat: EXAMPLE_SEAT,
    tribe: pick(names.tribes, PREFERRED.tribe),
    job: pick(names.jobs, PREFERRED.job),
    vehicleType: pick(names.vehicles, PREFERRED.vehicleType),
    good: pick(names.goods, PREFERRED.good),
    houseType: pick(names.buildings, PREFERRED.houseType),
    house: pick(
      names.houses.map((house) => house.name),
      PREFERRED.house,
    ),
    landscape: names.landscape[0] ?? ANY_OBJECT,
    point: 'p1',
    pointOrClear: 'p1',
    area: 'a1',
    areaOrWholeMap: 'a1',
    square: 'sq1',
    range: EXAMPLE_RANGE,
    seconds: EXAMPLE_SECONDS,
    people: 'g1',
    vehicles: 'g2',
    buildings: 'g3',
    animals: 'g4',
    newPeople: 'g1',
    newPeopleOrKeep: 'g1',
    newVehicles: 'g2',
    newBuildings: 'g3',
    newAnimals: 'g4',
    rule: 'r1',
    text: 't1',
    page: 'pg1',
    tribute: 'tr1',
    signal: 'sg1',
    map: 's1',
    separateMap: { campaign: EXAMPLE_SEAT, mission: EXAMPLE_COUNT },
    stance: 'enemy',
    personTraits: ['invulnerable'],
    animalTraits: ['neverBreeds'],
    chestContents: ['goods'],
    buildingTrait: 'indestructible',
    flag: true,
    integer: EXAMPLE_COUNT,
    count: EXAMPLE_COUNT,
    atLeastOne: EXAMPLE_COUNT,
    limit: EXAMPLE_COUNT,
    weather: 'rain',
    density: EXAMPLE_DENSITY,
    landscapeSize: EXAMPLE_COUNT,
    marker: EXAMPLE_MARKER,
    infoLine: EXAMPLE_INFO_LINE,
  };
}

/** The example's value of field `field`, a field the blank line leaves unfilled. */
function exampleOf(field: LineField, values: { readonly [V in LineValue]: unknown }, names: MapContentNames) {
  if (field.name === 'species') return pick(names.species, PREFERRED.species);
  if (field.name === 'level') return EXAMPLE_LEVEL;
  if (SECOND_SEATS.has(field.name)) return OTHER_SEAT;
  return values[field.value];
}

/** One field in a signature: `name: type`, or `name?: type = neutral` for an optional one. */
function fieldText(field: LineField, line: TypedLine, optional: ReadonlySet<string>): string {
  const isOptional = optional.has(field.name) || 'default' in field;
  if (!isOptional) return `${field.name}: ${field.value}`;
  const neutral = storedIn(line, field);
  const text = neutral === null || neutral === undefined ? SEAT_TRIBE_TEXT : JSON.stringify(neutral);
  return `${field.name}?: ${field.value} = ${text}`;
}

/** What one kind's entry is made of. */
interface KindParts {
  readonly table: Table;
  readonly kind: ConditionKind | ActionKind;
  readonly fields: readonly LineField[];
  /** The kind's blank line. */
  readonly slot: SlotLine;
  readonly sentence: ReturnType<typeof goalSentence>;
}

/** Value types a field counts in, which a sentence may count from one. */
const COUNTED: ReadonlySet<LineValue> = new Set(['count', 'integer', 'atLeastOne']);

/** A note for each field of `slot`'s line a sentence counts from one while the JSON counts from zero. */
function fromOneNotes(slot: SlotLine, fields: readonly LineField[]): string[] {
  return fields.flatMap((field) => {
    if (!COUNTED.has(field.value)) return [];
    const pick = slotPick(slot, field.name);
    return pick.kind === 'number' && pick.fromOne
      ? [`${field.name} counts from 0 in JSON; a sentence counts it from 1, so 0 reads "1".`]
      : [];
  });
}

/** The shortcut entries of the editor that write `kind`, each named once. */
function shortcutNotes(kind: string, vocabulary: RuleVocabulary): string[] {
  const shortcuts = Object.keys(vocabulary.shortcuts) as Shortcut[];
  return shortcuts.flatMap((shortcut) => {
    const { kinds } = entryFacts({ table: 'shortcuts', kind: shortcut });
    if (!kinds.includes(kind)) return [];
    const writes = kinds.length === 1 ? `two ${kind} lines, one each way` : `${kinds.join(' and ')} together`;
    return [`The editor's shortcut "${shortcut}" writes ${writes}.`];
  });
}

function kindEntry(parts: KindParts, vocabulary: RuleVocabulary, names: MapContentNames): CatalogueEntry {
  const { table, kind, fields, slot, sentence } = parts;
  const blank = slot.line;
  const optional = optionalFields(sentence);
  const values = exampleValues(names);
  const example: Record<string, unknown> = { kind };
  for (const field of fields) {
    const stored = storedIn(blank, field);
    const isSeatTribe = optional.has(field.name) && stored === null;
    example[field.name] = isSeatTribe ? values.tribe : (stored ?? exampleOf(field, values, names));
  }
  const words: Readonly<Record<string, string | undefined>> = vocabulary.search[table];
  const entry =
    table === 'goals' ? { table, kind: kind as ConditionKind } : { table, kind: kind as ActionKind };
  const facts = entryFacts(entry);
  const note = KIND_NOTES[kind];
  return {
    section: table === 'goals' ? 'conditions' : 'actions',
    name: kind,
    signature: `{${fields.map((field) => fieldText(field, blank, optional)).join(', ')}}`,
    sentence: templateText(sentence, new Set(fields.map((field) => field.name))),
    example: JSON.stringify(example),
    notes: [
      ...(note === undefined ? [] : [note]),
      ...Object.entries(FIELD_NOTES[kind] ?? {}).map(([name, meaning]) => `${name}: ${meaning}`),
      ...fromOneNotes(slot, fields),
      ...shortcutNotes(kind, vocabulary),
    ],
    terms: [
      ...fields.map((field) => field.name),
      ...facts.aliases,
      ...originalNames(table, kind),
      ...(words[kind] ?? '').split(' '),
    ].filter((term) => term !== ''),
    legend: [FIELDS_KEY, ...new Set(fields.map((field) => valueKey(field.value)))],
  };
}

/** Every condition and action kind of the format, each with its signature, template and example. */
export function lineEntries(context: SentenceContext, names: MapContentNames): readonly CatalogueEntry[] {
  const { vocabulary } = context;
  const conditions = (Object.keys(GOAL_FIELDS) as ConditionKind[]).map((kind) => {
    const blank = blankGoal(kind);
    const sentence = goalSentence(blank, context);
    const slot = { list: 'conditions', line: blank } as const;
    return kindEntry({ table: 'goals', kind, fields: GOAL_FIELDS[kind], slot, sentence }, vocabulary, names);
  });
  const actions = (Object.keys(RESULT_FIELDS) as ActionKind[]).map((kind) => {
    const blank = blankResult(kind);
    const sentence = resultSentence(blank, context);
    const slot = { list: 'actions', line: blank } as const;
    return kindEntry(
      { table: 'results', kind, fields: RESULT_FIELDS[kind], slot, sentence },
      vocabulary,
      names,
    );
  });
  return [...conditions, ...actions];
}
