import {
  ANIMAL_AGES,
  type ChestTypeName,
  FIGHT_EXPERIENCE_FULL,
  LOGIC_SOUND_NAMES,
  MAP_MUSIC_NAMES,
  MISSION_SPAWN_HUMANS,
  MISSION_TRIBUTE_GOODS,
  peopleIndex,
  SCRIPT_EFFECTS,
  SOLDIER_PROFESSION,
  UI_CONTROLS,
} from '@open-northland/data';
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
  ActionLine,
  ConditionLine,
  FIRST_BUILDING_STAGE,
  GOAL_FIELDS,
  type Group,
  LINE_CHOICES,
  LINE_TARGETS,
  type LineField,
  type LineValue,
  MAX_FISH_PER_SWARM,
  type MapContentNames,
  RESULT_FIELDS,
  SEAT_VALUES,
  storedIn,
  UNARMED_FIGURE_LINES,
} from '@open-northland/map-format';
import { isRecord } from '../edits/envelope.js';
import type { CatalogueEntry } from './entry.js';
import { optionalFields, templateText } from './template.js';
import { valueKey } from './values.js';

type Table = 'goals' | 'results';
type TypedLine = ConditionLine | ActionLine;

/** The legend key of the signature notation every line kind uses. */
export const FIELDS_KEY = 'fields';
export const FIELDS_LEGEND =
  'fields: "name: type" must be written; "name?: type = v" is optional, v is its neutral value. "the seat\'s tribe" is the tribe of the seat the line names. Write every line as {"kind": ..., fields}; null is never a valid value.';

/** What an optional tribe beside a seat holds at rest. */
const SEAT_TRIBE_TEXT = "the seat's tribe";

/** When the game counts a seat out, which seatDefeated and the eliminate ending wait for. */
const SEAT_OUT =
  'Holds once the seat is out: the game puts out a seat in the match left without a living grown man or hero (a soldier and the heroine count; women, children and buildings do not), checking after the first minute and then about every ten seconds, and a seat that gives up. A seat out of the match from the start (closed, or left empty in the lobby) or one that never dies (neverDies) never holds it.';

/** Facts of a kind no field type carries: caps of the game and what a line does beyond its sentence. */
const KIND_NOTES: { readonly [K in ConditionKind | ActionKind]?: string } = {
  spawnPeople: `Places at most ${MISSION_SPAWN_HUMANS} people per line.`,
  randomTimePassed:
    'Without minSeconds it draws whole seconds from half of seconds, rounded down, to just under seconds; under 2 seconds it holds at once. With minSeconds it draws from minSeconds to seconds, both included.',
  addTributeGoods: `A tribute asks at most ${MISSION_TRIBUTE_GOODS} goods; a further one does nothing.`,
  showPage:
    'Ends the rule pass once the rest of its rule\'s actions ran, whichever seat it names. To brief each player of a multiplayer map apart, write one showPage per seat, or one of seat "thisSeat" in a rule with seats.',
  switchOffAllRules: 'Switches every rule off, its own included; the rest of its actions still run.',
  travelToMap: 'Acts once the rule pass is over; an end beats a start.',
  returnToMainMap: 'Acts once the rule pass is over.',
  winMatch:
    'Decides the seat for good on a multiplayer map; on a scenario a later loseMatch or the seat dying out still makes it a loss. See concepts "ending" for the default ending it turns off.',
  loseMatch: 'Decides the seat for good. See concepts "ending" for the default ending it turns off.',
  timePassed:
    'Counts from when its rule was switched on, so it is game time only in a rule active from the start. N seconds after the map starts: a rule with "active": true and timePassed N that nothing switches on again.',
  sendGroup:
    'destination names a point, where the group goes, or a route, whose nodes each member marches through in order on his own. People: soldiers march as on an attack order and fight the enemies they meet unless the line is peaceful (see concepts "fighting"), civilians walk; along a route a man a fight or a need takes off it walks back onto it. Vehicles along a route: each drives the legs on its own, a siege vehicle each leg as an attack-move, fighting what it meets unless the line is peaceful; ships take a route whose nodes lie on water. A route node no way leads to is passed by. A member already on this march keeps his place on it when the line runs again, and on a march that stays one who reached the end stays there, so a repeating rule or a new wave in the same group moves only the members it adds; any other order that takes a member (another send, a teleport, a player\'s order) ends his march. To march through several waypoints, draw a route (apply_edits type route) and send the group along it with one line, not a chain of rules with a point each.',
  groupGone: 'Holds while nothing of the group is left, also before anything joined it.',
  seatDefeated: SEAT_OUT,
  never: 'Holds on no check: a rule that requires all of its conditions, this one among them, never fires.',
  placeChest: "Lays a closed chest at the point, which hands out its contents as a map's chest does.",
};

const OWNER = 'the seat that owns what the line places.';
const RECEIVER = 'the seat that receives them.';
const SCREEN = 'the seat whose screen shows the line ("every" for all).';
/** Whose units a counting info line counts. */
const COUNTED_UNITS =
  'whose units the line counts: absent "own", the seat that sees it; a seat; or "enemies", the sum over every seat at enemy stance with the one that sees it. It counts units that seat cannot see.';
/** Where a field of a march along a route counts: a line sending to a point does not read it. */
const ROUTE_ONLY = 'read only where destination names a route, left out with a point:';

/** What laying an object or a chest by force does. */
const FORCED = 'true: lays it even on taken ground; false: only where the ground is free.';

/** What a field means in a kind where its name alone does not say it. */
const FIELD_NOTES: { readonly [K in ConditionKind | ActionKind]?: Readonly<Record<string, string>> } = {
  spawnPeople: { seat: OWNER },
  spawnVehicle: { seat: OWNER },
  spawnBuilding: { seat: OWNER },
  spawnAnimal: { seat: 'the owner of the animal; "wild" for a wild one.' },
  transferGroup: { to: RECEIVER },
  placeObject: { force: FORCED },
  placeChest: { force: FORCED },
  sendGroup: {
    fromEnd: `${ROUTE_ONLY} true marches the route from its last node to its first.`,
    atEnd: `${ROUTE_ONLY} what each member does at the node his march ends on.`,
    peaceful:
      'true: nobody in the group attacks on the way, soldiers only walk and siege vehicles only drive; absent, they attack what they meet. Vehicles sent to a point attack nothing on the way anyway, so there it changes nothing.',
  },
  setSignal: { seat: "the seat whose plan's signalRaised conditions read it." },
  showPage: { seat: 'the seat shown the page, alone ("every" for all).' },
  clearInfoLine: { seat: SCREEN },
  showInfoText: { seat: SCREEN },
  showInfoGoodsAmountInArea: { seat: SCREEN, countedSeat: COUNTED_UNITS },
  showInfoBuildingCountInArea: { seat: SCREEN, countedSeat: COUNTED_UNITS },
  showInfoPersonCountInArea: { seat: SCREEN, countedSeat: COUNTED_UNITS },
  showInfoSoldierCountInArea: { seat: SCREEN, countedSeat: COUNTED_UNITS },
  showInfoAnimalCountInArea: { seat: SCREEN, countedSeat: COUNTED_UNITS },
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
const SECOND_SEATS: ReadonlySet<string> = new Set(['to', 'b', 'seen', 'partner', 'victim', 'owner']);
/** The level an example level change names. */
const EXAMPLE_LEVEL = 1;
/** The separate map an example names. */
const EXAMPLE_CAMPAIGN = 1;
const EXAMPLE_MISSION = 3;
const EXAMPLE_COUNT = 8;
/** An example chance: one judging in four. */
const EXAMPLE_CHANCE_PCT = 25;
/** An example health share: half the full hit points. */
const EXAMPLE_HEALTH_PCT = 50;
/** An example share of a group: one member in ten. */
const EXAMPLE_SHARE_PCT = 10;
/** An example darkness: a dusk, its lamps just lit. */
const EXAMPLE_DARKNESS_PCT = 40;
const EXAMPLE_RANGE = 6;
const EXAMPLE_SECONDS = 600;
const EXAMPLE_MIN_SECONDS = 120;
const EXAMPLE_DENSITY = 800;
const EXAMPLE_MARKER = 3;
const EXAMPLE_INFO_LINE = 0;
/** What an example names where the data pack has no landscape object. */
const ANY_OBJECT = 'object';
const EXAMPLE_FILM = 0;
/** An asset id of the form a map's film takes. */
const EXAMPLE_MAP_FILM = '0123456789abcdef';
const EXAMPLE_OVERLAY = 0;
/** A dusk tint, as the shipped maps' evening writes it. */
const EXAMPLE_TINT = '#675e57';
/** A person's own pool and drawn size in percent: a tough one, half again as large. */
const EXAMPLE_HITPOINTS = 800;
const EXAMPLE_SCALE_PCT = 150;
/** The contents of a chest that hands out nothing beside a rule's reward. */
const EMPTY_CHEST_TYPE: ChestTypeName = 'empty';
/** The group an example names of each kind, and the one a second field of that kind names. */
const EXAMPLE_GROUPS: Readonly<Record<Group['kind'], string>> = {
  people: 'gp1',
  vehicles: 'gv1',
  buildings: 'gb1',
  animals: 'ga1',
};
const SECOND_GROUPS: Readonly<Record<Group['kind'], string>> = {
  people: 'gp2',
  vehicles: 'gv2',
  buildings: 'gb2',
  animals: 'ga2',
};
/** The second group a line of two groups names. */
const OTHER_GROUP = 'otherGroup';
/** The line that lays a closed chest. */
const CHEST_LINE = 'placeChest';
/** The line whose goods are weapons: the one it replaces, then the one it gives. */
const REARMING_LINE = 'replacePeopleWeapon';
const NEW_WEAPON_FIELD = 'newWeapon';

/** Example content names, each used where the data pack has it. */
const PREFERRED = {
  tribe: 'viking',
  species: 'wolves',
  job: 'soldier_sword_short',
  vehicleType: 'ship_small',
  good: 'wood',
  houseType: 'barracks',
  set: 'viking',
  palette: 'ghost',
} as const;

const pick = (names: readonly string[], preferred: string): string =>
  names.includes(preferred) ? preferred : (names[0] ?? preferred);

/** What an example writes in a field of each value type, content names from the data pack. */
export function exampleValues(names: MapContentNames): { readonly [V in LineValue]: unknown } {
  const identity = peopleIndex(names.people).identityOf(pick(names.jobs, PREFERRED.job)) ?? {
    profession: SOLDIER_PROFESSION,
  };
  const houseType = pick(names.buildings, PREFERRED.houseType);
  const look =
    names.buildingLooks.find((each) => each.houseType === houseType && each.set === PREFERRED.set) ??
    names.buildingLooks.find((each) => each.houseType === houseType) ??
    names.buildingLooks[0];
  return {
    seat: EXAMPLE_SEAT,
    wildSeat: EXAMPLE_SEAT,
    everySeat: EXAMPLE_SEAT,
    countedSeat: EXAMPLE_SEAT,
    tribe: pick(names.tribes, PREFERRED.tribe),
    speciesForm: pick(names.species, PREFERRED.species),
    vehicleType: pick(names.vehicles, PREFERRED.vehicleType),
    good: pick(names.goods, PREFERRED.good),
    houseType,
    figure: identity,
    identity,
    building: look?.houseType ?? houseType,
    buildingSet: look?.set ?? PREFERRED.set,
    buildingVariant: look?.variant,
    buildingStage: FIRST_BUILDING_STAGE,
    landscape: names.landscape.find((name) => !names.chests.includes(name)) ?? ANY_OBJECT,
    point: 'p1',
    pointOrClear: 'p1',
    pointOrAnywhere: 'p1',
    pointOrEverywhere: 'p1',
    area: 'a1',
    areaOrWholeMap: 'a1',
    square: 'sq1',
    route: 'rt1',
    pointOrRoute: 'p1',
    routeEnd: LINE_CHOICES.routeEnd[0],
    movedPlace: 'p1',
    range: EXAMPLE_RANGE,
    seconds: EXAMPLE_SECONDS,
    minSeconds: EXAMPLE_MIN_SECONDS,
    people: EXAMPLE_GROUPS.people,
    vehicles: EXAMPLE_GROUPS.vehicles,
    buildings: EXAMPLE_GROUPS.buildings,
    animals: EXAMPLE_GROUPS.animals,
    newPeople: EXAMPLE_GROUPS.people,
    newPeopleOrKeep: EXAMPLE_GROUPS.people,
    newVehicles: EXAMPLE_GROUPS.vehicles,
    newVehiclesOrKeep: EXAMPLE_GROUPS.vehicles,
    newBuildings: EXAMPLE_GROUPS.buildings,
    newBuildingsOrKeep: EXAMPLE_GROUPS.buildings,
    newAnimals: EXAMPLE_GROUPS.animals,
    buildingsOrNone: EXAMPLE_GROUPS.buildings,
    group: EXAMPLE_GROUPS.people,
    namedGroup: EXAMPLE_GROUPS.people,
    rule: 'r1',
    rules: ['r1', 'r2'],
    counter: 'ct1',
    counterValue: EXAMPLE_COUNT,
    counterComparison: LINE_CHOICES.counterComparison[0],
    counterOperation: LINE_CHOICES.counterOperation[0],
    chance: EXAMPLE_CHANCE_PCT,
    healthShare: EXAMPLE_HEALTH_PCT,
    healthComparison: LINE_CHOICES.healthComparison[0],
    memberQuantifier: LINE_CHOICES.memberQuantifier[0],
    share: EXAMPLE_SHARE_PCT,
    darkness: EXAMPLE_DARKNESS_PCT,
    hitpointUnit: LINE_CHOICES.hitpointUnit[0],
    // An example of fish: one full swarm.
    fishCount: MAX_FISH_PER_SWARM,
    text: 't1',
    textOrNone: 't1',
    page: 'pg1',
    tribute: 'tr1',
    button: 'bt1',
    question: 'q1',
    questionAnswer: 1,
    signal: 'sg1',
    map: 's1',
    separateMap: { campaign: EXAMPLE_CAMPAIGN, mission: EXAMPLE_MISSION },
    stance: 'enemy',
    palettes: [pick(names.palettes, PREFERRED.palette)],
    personTraits: ['invulnerable'],
    animalTraits: ['neverBreeds'],
    chestContents: ['goods'],
    buildingTrait: 'indestructible',
    flag: true,
    integer: EXAMPLE_COUNT,
    count: EXAMPLE_COUNT,
    sourcedCount: EXAMPLE_COUNT,
    atLeastOne: EXAMPLE_COUNT,
    limit: EXAMPLE_COUNT,
    sightRange: EXAMPLE_COUNT,
    weather: LINE_CHOICES.weather[0],
    casualtyTally: LINE_CHOICES.casualtyTally[0],
    casualtySince: LINE_CHOICES.casualtySince[0],
    musicPlay: LINE_CHOICES.musicPlay[0],
    markerStyle: LINE_CHOICES.markerStyle[0],
    removalObjects: LINE_CHOICES.removalObjects[0],
    density: EXAMPLE_DENSITY,
    landscapeSize: EXAMPLE_COUNT,
    marker: EXAMPLE_MARKER,
    infoLine: EXAMPLE_INFO_LINE,
    sound: LOGIC_SOUND_NAMES[0],
    music: MAP_MUSIC_NAMES[0],
    uiControl: UI_CONTROLS[0],
    effect: SCRIPT_EFFECTS[0],
    effectShare: 50,
    mapFilm: EXAMPLE_MAP_FILM,
    film: EXAMPLE_FILM,
    overlay: EXAMPLE_OVERLAY,
    tint: EXAMPLE_TINT,
    animalAge: ANIMAL_AGES[0],
    chestType: EMPTY_CHEST_TYPE,
    personHitpoints: EXAMPLE_HITPOINTS,
    personScale: EXAMPLE_SCALE_PCT,
    fightPoints: FIGHT_EXPERIENCE_FULL,
  };
}

/** The example's value of field `field` of kind `kind`, a field the blank line leaves unfilled: a field
 *  of several kinds of group names a group of its first kind, a second one of its last, the chest line a
 *  closed chest and the weapon line two weapons. */
function exampleOf(
  line: string,
  field: LineField,
  values: { readonly [V in LineValue]: unknown },
  names: MapContentNames,
) {
  if (field.name === 'species') return pick(names.species, PREFERRED.species);
  // A profession line names a trade, never a weapon, which the loader refuses there.
  if (UNARMED_FIGURE_LINES.has(line) && field.value === 'figure' && isRecord(values.figure)) {
    const { weapon: _, ...unarmed } = values.figure;
    return unarmed;
  }
  if (line === CHEST_LINE && field.value === 'landscape') return names.chests[0] ?? ANY_OBJECT;
  if (line === REARMING_LINE && field.value === 'good') {
    const weapons = (names.equipment?.goods ?? []).flatMap(({ good, slot }) =>
      slot === 'weapon' ? [good] : [],
    );
    const [first = values.good, second = first] = weapons;
    return field.name === NEW_WEAPON_FIELD ? second : first;
  }
  if (field.name === 'level') return EXAMPLE_LEVEL;
  if (SECOND_SEATS.has(field.name)) return OTHER_SEAT;
  const kind = field.name === OTHER_GROUP ? field.groups?.at(-1) : field.groups?.[0];
  return kind === undefined ? values[field.value] : EXAMPLE_GROUPS[kind];
}

/** A field's type in a signature: its value type, and for a field of several kinds of group the kinds,
 *  `group(people|vehicles)`. */
const typeText = (field: LineField): string =>
  field.groups === undefined ? field.value : `${field.value}(${field.groups.join('|')})`;

/** One field in a signature: `name: type`, or `name?: type = neutral` for an optional one. */
function fieldText(field: LineField, line: TypedLine, optional: ReadonlySet<string>): string {
  const isOptional = optional.has(field.name) || 'default' in field;
  if (!isOptional) return `${field.name}: ${typeText(field)}`;
  const neutral = storedIn(line, field);
  const text = neutral === null || neutral === undefined ? SEAT_TRIBE_TEXT : JSON.stringify(neutral);
  return `${field.name}?: ${typeText(field)} = ${text}`;
}

/** What one kind's entry is made of. */
interface KindParts {
  readonly table: Table;
  readonly kind: ConditionKind | ActionKind;
  readonly fields: readonly LineField[];
  /** The kind's blank line. */
  readonly slot: SlotLine;
  readonly sentence: ReturnType<typeof goalSentence>;
  /** The sentence of a line of the kind, the example's. */
  sentenceOf(line: Readonly<Record<string, unknown>>): ReturnType<typeof goalSentence>;
}

/** The group kind a field naming one group holds, or undefined for any other field. */
function groupKindOf(field: LineField): Group['kind'] | undefined {
  const target = LINE_TARGETS[field.value];
  return target === 'people' || target === 'vehicles' || target === 'buildings' || target === 'animals'
    ? target
    : undefined;
}

/**
 * The example line of `kind`: the blank line's values, every field it leaves unfilled filled. A seat
 * or a group a field before names already, a later one names another.
 */
function exampleLine(parts: KindParts, optional: ReadonlySet<string>, names: MapContentNames) {
  const { kind, fields, slot } = parts;
  const values = exampleValues(names);
  const example: Record<string, unknown> = { kind };
  const named = new Set<unknown>();
  for (const field of fields) {
    const stored = storedIn(slot.line, field);
    // A field at the default the format gives it is left out, as the format writes it.
    if ('default' in field && stored === field.default) continue;
    const isSeatTribe = optional.has(field.name) && stored === null;
    let value = isSeatTribe ? values.tribe : (stored ?? exampleOf(kind, field, values, names));
    const group = groupKindOf(field);
    if ((stored === null || stored === undefined) && named.has(value)) {
      if (SEAT_VALUES.has(field.value)) value = OTHER_SEAT;
      else if (group !== undefined) value = SECOND_GROUPS[group];
    }
    if (SEAT_VALUES.has(field.value) || group !== undefined) named.add(value);
    // The format leaves a field at its default out.
    if (!('default' in field) || value !== field.default) example[field.name] = value;
  }
  return example;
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
  const example = exampleLine(parts, optional, names);
  const words: Readonly<Record<string, string | undefined>> = vocabulary.search[table];
  const entry =
    table === 'goals' ? { table, kind: kind as ConditionKind } : { table, kind: kind as ActionKind };
  const facts = entryFacts(entry);
  const note = KIND_NOTES[kind];
  return {
    section: table === 'goals' ? 'conditions' : 'actions',
    name: kind,
    signature: `{${fields.map((field) => fieldText(field, blank, optional)).join(', ')}}`,
    sentence: templateText(parts.sentenceOf(example), new Set(fields.map((field) => field.name))),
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
    const sentenceOf = (line: unknown) => goalSentence(ConditionLine.parse(line), context);
    return kindEntry(
      { table: 'goals', kind, fields: GOAL_FIELDS[kind], slot, sentence, sentenceOf },
      vocabulary,
      names,
    );
  });
  const actions = (Object.keys(RESULT_FIELDS) as ActionKind[]).map((kind) => {
    const blank = blankResult(kind);
    const sentence = resultSentence(blank, context);
    const slot = { list: 'actions', line: blank } as const;
    const sentenceOf = (line: unknown) => resultSentence(ActionLine.parse(line), context);
    return kindEntry(
      { table: 'results', kind, fields: RESULT_FIELDS[kind], slot, sentence, sentenceOf },
      vocabulary,
      names,
    );
  });
  return [...conditions, ...actions];
}
