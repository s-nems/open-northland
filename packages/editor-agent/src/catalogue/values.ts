import {
  ANIMAL_AGES,
  CAMPAIGN_FILM_SLOTS,
  FIGHT_EXPERIENCE_FULL,
  FULL_DARKNESS_PCT,
  HOUSE_LANDSCAPE_OVERLAY_SLOTS,
  MAP_MUSIC_NAMES,
  MISSION_GUI_MARKERS,
  MISSION_INFO_LINES,
  MISSION_QUESTION_MAX_ANSWERS,
  PLACED_HITPOINTS_MAX,
  PLACED_HITPOINTS_MIN,
  PLACED_SCALE_FULL_PCT,
  PLACED_SCALE_MAX_PCT,
  PLACED_SCALE_MIN_PCT,
  SCRIPT_EFFECTS,
  SEAT_MAX,
  UI_CONTROLS,
} from '@open-northland/data';
import {
  CHANCE_MAX_PCT,
  FISH_PER_LINE_MAX,
  GROUP_ID_PREFIXES,
  type Group,
  HALF_TIME_MIN_SECONDS,
  HEALTH_SHARE_MAX_PCT,
  LANDSCAPE_SIZE_MAX,
  LINE_CHOICES,
  type LineValue,
  MAX_FISH_PER_SWARM,
  NEUTRAL_TINT_COLOUR,
  NUMBER_SOURCE_FIELDS,
  SHARE_WHOLE_PCT,
  THIS_SEAT,
  UNTAGGED_GROUPS,
  WEATHER_DENSITY_MAX,
  WEATHER_DENSITY_STEP,
} from '@open-northland/map-format';

type GroupKind = Group['kind'];

const SEATS = `a seat 0..${SEAT_MAX}`;
/** The form every seat field also takes in a rule with seats. */
const THIS_SEAT_FORM = `; or "${THIS_SEAT}" in a rule with seats: the seat of each run`;
/** What one unit of each kind of group is, and the group's kind as a group's text names it. */
const MEMBER: Readonly<Record<GroupKind, string>> = {
  people: 'person',
  vehicles: 'vehicle',
  buildings: 'building',
  animals: 'animal',
};
const KIND_WORD: Readonly<Record<GroupKind, string>> = { ...MEMBER, people: 'people' };
const VOWEL = /^[aeiou]/;
/** `a people group id "gp<n>"`, `an animal group id "ga<n>"`. */
const groupId = (kind: GroupKind) => {
  const word = KIND_WORD[kind];
  return `${VOWEL.test(word) ? 'an' : 'a'} ${word} group id "${GROUP_ID_PREFIXES[kind]}<n>"`;
};
const GROUP = (kind: GroupKind) =>
  `${groupId(kind)}, or "${UNTAGGED_GROUPS[kind]}": every ${MEMBER[kind]} never given a group, of every seat`;
const NEW_GROUP = (kind: GroupKind) =>
  `${groupId(kind)} that receives what the line makes or regroups, or "none": no group, taken out of any`;
const KEEP = '; or "keep": they keep the groups they have';
const choices = (options: readonly string[]) => options.map((option) => JSON.stringify(option)).join(', ');

/** The numbers a line may read from the running map, each as its kind is written. */
const SOURCE_FORMS = `a number read from the map when the line is judged or run: ${Object.entries(
  NUMBER_SOURCE_FIELDS,
)
  .map(([kind, fields]) => `{"kind": "${kind}", ${fields.map(({ name }) => `"${name}"`).join(', ')}}`)
  .join(', ')}`;

/** What a field of each value type takes, as the legend explains it to the agent. */
export const VALUE_TEXTS: { readonly [V in LineValue]: string } = {
  seat: `${SEATS}${THIS_SEAT_FORM}`,
  wildSeat: `${SEATS}, or "wild": the owner of wild animals${THIS_SEAT_FORM}`,
  everySeat: `${SEATS}, or "every": every existing player${THIS_SEAT_FORM}`,
  countedSeat: `${SEATS}, "own": the seat that sees the line, or "enemies": every seat at enemy stance with it${THIS_SEAT_FORM}`,
  tribe: 'a tribe name (search in "tribe"); a field named species takes an animal species',
  speciesForm:
    'an animal or monster species name (search in "tribe"), or "ownForm": back into the person\'s own body',
  figure:
    'who the line makes or names: {"profession", "hero"?, "stage"?, "sex"?, "weapon"?, "tribe"?} as a unit names a person (a "job" search gives each job\'s fields), "tribe" left out for the people of the line\'s seat; or {"species"} for a monster',
  identity:
    'a person of whatever people: {"profession", "hero"?, "stage"?, "sex"?, "weapon"?}, as a unit names him; a soldier without a weapon is the unarmed soldier',
  vehicleType: 'a vehicle type name (search in "vehicleType")',
  good: 'a good name (search in "good")',
  houseType: 'a house type name (search in "houseType")',
  building: 'the house type of the building the line stands (search in "house" for its looks)',
  buildingSet: 'the building set of its look (search in "house")',
  buildingVariant: "the look's variant, written exactly where its set has several looks of the type",
  buildingStage: "the look's stage from 0, left out for the first",
  landscape: 'a landscape object name of the data pack',
  point: 'a point id "p<n>"',
  pointOrClear: 'a point id "p<n>", or "clear": the marker is taken away',
  pointOrAnywhere: 'a point id "p<n>", or "anywhere": a free node the game draws over the whole map',
  pointOrEverywhere:
    'a point id "p<n>" the sound comes from, or "everywhere": it sounds alike wherever the view stands',
  area: 'an area id "a<n>": the hexes within its range of its node',
  areaOrWholeMap: 'an area id "a<n>", or "wholeMap"',
  square: 'a square id "sq<n>"',
  route: 'a route id "rt<n>": the nodes it leads through, in order',
  pointOrRoute:
    'a point id "p<n>", which the group goes to, or a route id "rt<n>", whose nodes it marches through in order',
  routeEnd: `${choices(LINE_CHOICES.routeEnd)}: at the node his march ends on, a member takes his place round it, goes on to the node the march started from and round again, or turns and goes the route back, again and again; absent is "${LINE_CHOICES.routeEnd[0]}"`,
  movedPlace: 'a point id "p<n>" or an area id "a<n>" that follows no group',
  range: 'hexes, 0 or more',
  seconds: 'seconds of game time, 0 or more; a sentence shows 90 as "1 min 30 s"',
  minSeconds: `the fewest seconds of game time a random time draws, at most its seconds; ${HALF_TIME_MIN_SECONDS}, the default, draws from half of its seconds instead`,
  people: GROUP('people'),
  vehicles: GROUP('vehicles'),
  buildings: GROUP('buildings'),
  animals: GROUP('animals'),
  newPeople: NEW_GROUP('people'),
  newPeopleOrKeep: `${NEW_GROUP('people')}${KEEP}`,
  newVehicles: NEW_GROUP('vehicles'),
  newVehiclesOrKeep: `${NEW_GROUP('vehicles')}${KEEP}`,
  newBuildings: NEW_GROUP('buildings'),
  newBuildingsOrKeep: `${NEW_GROUP('buildings')}${KEEP}`,
  newAnimals: NEW_GROUP('animals'),
  buildingsOrNone: `${GROUP('buildings')}; or "none": no building`,
  group:
    'a group of a kind its field lists, group(people|vehicles) taking "gp<n>" or "gv<n>", or that kind\'s untagged form ("untaggedPeople"); the kind picks what the line does',
  namedGroup:
    'a group id of any kind ("gp<n>", "gv<n>", "gb<n>", "ga<n>"), which stands where its member longest on the map stands',
  rule: 'a rule id "r<n>"',
  rules: 'a list of rule ids ["r<n>", ...], each once',
  counter:
    'a counter id "ct<n>" of the script\'s counters, or "sc<n>" of the shared counters the main map declares and every sub-map reads and writes',
  counterValue: `a whole number of either sign, 32-bit, or ${SOURCE_FORMS}`,
  counterComparison: `${choices(LINE_CHOICES.counterComparison)}: the counter is at least, at most or exactly the value`,
  counterOperation: `${choices(LINE_CHOICES.counterOperation)}: the line adds its amount to the counter, takes it away, multiplies the counter by it, or divides the counter by it rounding down; "add" when left out`,
  chance: `a chance in percent 1..${CHANCE_MAX_PCT}, drawn anew at each judging`,
  healthShare: `a share of a unit's full hit points in percent 1..${HEALTH_SHARE_MAX_PCT}`,
  healthComparison: `${choices(LINE_CHOICES.healthComparison)}: a member has at most the share left, or less than it, so "below" ${HEALTH_SHARE_MAX_PCT} is any damage; "atMost" when left out`,
  memberQuantifier: `${choices(LINE_CHOICES.memberQuantifier)}: some living member of the group, or every one, a group with no living member holding for neither; "${LINE_CHOICES.memberQuantifier[0]}" when left out`,
  share: `a share of a group in percent 1..${SHARE_WHOLE_PCT}: each member draws whether he is reached; ${SHARE_WHOLE_PCT}, the default, reaches every member and draws nothing`,
  darkness: `how far the whole world's light falls toward a full night, in percent 0..${FULL_DARKNESS_PCT}; 0 is the map's own light`,
  hitpointUnit: `${choices(LINE_CHOICES.hitpointUnit)}: hit points, or a share in percent of each target's full hit points, then 1..${HEALTH_SHARE_MAX_PCT}`,
  fishCount: `fish 1..${FISH_PER_LINE_MAX}; a swarm holds at most ${MAX_FISH_PER_SWARM}`,
  text: 'a text id "t<n>", or its words inline: {"<language>": "..."} in the map\'s languages',
  textOrNone: 'a text id "t<n>", its words inline as for a text, or "none": no such text',
  page: 'a briefing page id "pg<n>"',
  tribute: 'a tribute id "tr<n>"',
  button: 'a button id "bt<n>"',
  question: 'a question id "q<n>"',
  questionAnswer: `an answer of the line's question by its place among the question's answers, 1..${MISSION_QUESTION_MAX_ANSWERS}`,
  signal: 'a signal id "sg<n>"',
  map: 'a sub-map id "s<n>", or {"campaign": n, "mission": n} for a separate map',
  separateMap: '{"campaign": n, "mission": n}',
  stance: '"friend", "neutral" or "enemy"',
  palettes:
    "a list of the data pack's randompalette.ini recipe names, laid in order as a people group's palettes; [] gives each person his own look",
  personTraits: 'a list of person trait names, [] for none (search in "traits")',
  animalTraits: 'a list of animal trait names, [] for none (search in "traits")',
  chestContents: 'a list of chest content names (search in "traits")',
  buildingTrait: 'one building trait name (search in "traits")',
  flag: 'true or false',
  integer: 'a whole number of either sign',
  count: 'a whole number, 0 or more',
  sourcedCount: `a whole number, 0 or more, or ${SOURCE_FORMS}; below zero counts as none`,
  atLeastOne: 'a whole number, 1 or more',
  limit: 'a whole number 1 or more, or "all"',
  sightRange: 'the most hexes each eye of the seat sees, a whole number 0 or more, or "normal": each its own',
  weather: choices(LINE_CHOICES.weather),
  casualtyTally: `${choices(LINE_CHOICES.casualtyTally)}: the seat's people who died, its soldiers who died, or the people it killed`,
  casualtySince: `${choices(LINE_CHOICES.casualtySince)}: count from the match's start, or only since the rule was last switched on; absent is "start"`,
  musicPlay: `${choices(LINE_CHOICES.musicPlay)}: the music plays over and over from then on, or one pass before the music the seat heard before plays on; absent is "loop"`,
  markerStyle: choices(LINE_CHOICES.markerStyle),
  removalObjects: `${choices(LINE_CHOICES.removalObjects)}: every object, or those of one kind`,
  density: `0..${WEATHER_DENSITY_MAX} in steps of ${WEATHER_DENSITY_STEP}; 0 clears the weather; a sentence shows it as a percent, the value / ${WEATHER_DENSITY_STEP}`,
  landscapeSize: `0..${LANDSCAPE_SIZE_MAX}; 0 clears the point`,
  marker: `a screen marker slot 0..${MISSION_GUI_MARKERS - 1}`,
  infoLine: `an info line 0..${MISSION_INFO_LINES - 1}, from the top; a sentence counts it from 1, so 0 reads "info line 1"`,
  sound:
    'a sound name (search in "sound"), or {"recording": "<asset id>"}: a recording of the map, the asset id of one of its recording files (find_things kinds ["file"])',
  music: `${choices(MAP_MUSIC_NAMES)}: a piece of the original's music; {"recording": "<asset id>"}: a recording of the map, which loops; or "mapMusic": the music the map or sub-map lists`,
  uiControl: `${choices(UI_CONTROLS)}: a control of the game's interface, highlighted while it is on screen`,
  effect: `${choices(SCRIPT_EFFECTS)}: an effect applied to living bodies`,
  effectShare: '1..100, percent of a full effect (100 freezes solid for frost)',
  mapFilm:
    'a film of the map: the asset id of one of its film files (find_things kinds ["file"]), which the line plays with its subtitles',
  film: `a film of the map's campaign 0..${CAMPAIGN_FILM_SLOTS - 1}, which only ends the map`,
  overlay: `an overlay slot of the building's graphics 0..${HOUSE_LANDSCAPE_OVERLAY_SLOTS - 1}`,
  tint: `a colour "#rrggbb", lowercase, each channel / 128 multiplying the ground; "${NEUTRAL_TINT_COLOUR}" takes the tint off`,
  animalAge: choices(ANIMAL_AGES),
  chestType: 'a chest\'s contents name (search in "chestType")',
  personHitpoints: `hit points ${PLACED_HITPOINTS_MIN}..${PLACED_HITPOINTS_MAX}, a person's own pool, or ${SOURCE_FORMS}, taken as the nearest bound past them`,
  fightPoints: `points of fight experience 0..${FIGHT_EXPERIENCE_FULL}, or ${SOURCE_FORMS}, taken as the nearest bound past them; ${FIGHT_EXPERIENCE_FULL} makes a veteran`,
  personScale: `a drawn size in percent ${PLACED_SCALE_MIN_PCT}..${PLACED_SCALE_MAX_PCT}, or ${SOURCE_FORMS}, taken as the nearest bound past them; ${PLACED_SCALE_FULL_PCT} is his look's own size`,
};

/** The legend key of a line value type. */
export const valueKey = (value: LineValue): string => `value:${value}`;

/** The legend line of each line value type, by its key. */
export const VALUE_LEGEND: ReadonlyMap<string, string> = new Map(
  (Object.keys(VALUE_TEXTS) as LineValue[]).map((value) => [
    valueKey(value),
    `${value}: ${VALUE_TEXTS[value]}`,
  ]),
);
