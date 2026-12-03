import { MISSION_GUI_MARKERS, MISSION_INFO_LINES, SEAT_MAX } from '@open-northland/data';
import {
  LANDSCAPE_SIZE_MAX,
  type LineValue,
  WEATHER_DENSITY_MAX,
  WEATHER_DENSITY_STEP,
} from '@open-northland/map-format';

const SEATS = `a seat 0..${SEAT_MAX}`;
const VOWEL = /^[aeiou]/;
/** `a people group`, `an animal group`. */
const groupOf = (kind: string) => `${VOWEL.test(kind) ? 'an' : 'a'} ${kind} group`;
const GROUP = (one: string, kind = one) =>
  `${groupOf(kind)} id "g<n>", or "untagged": every ${one} in no group, of every seat`;
const NEW_GROUP = (one: string, kind = one) =>
  `${groupOf(kind)} id "g<n>" that receives what the line makes, counts or regroups, or "none": no group, taken out of any`;

/** What a field of each value type takes, as the legend explains it to the agent. */
export const VALUE_TEXTS: { readonly [V in LineValue]: string } = {
  seat: `${SEATS}, or "wild", which the game reads as no seat`,
  wildSeat: `${SEATS}, or "wild": the owner of wild animals`,
  everySeat: `${SEATS}, or "every": every existing player`,
  tribe: 'a tribe name (search in "tribe"); a field named species takes an animal species',
  job: 'a job name (search in "job")',
  vehicleType: 'a vehicle type name (search in "vehicleType")',
  good: 'a good name (search in "good")',
  houseType: 'a house type name (search in "houseType")',
  house: 'a house name (search in "house"); the line\'s level picks the building on its chain',
  landscape: 'a landscape object name of the data pack',
  point: 'a point id "p<n>"',
  pointOrClear: 'a point id "p<n>", or "clear": the marker is taken away',
  area: 'an area id "a<n>": the hexes within its range of its node',
  areaOrWholeMap: 'an area id "a<n>", or "wholeMap"',
  square: 'a square id "sq<n>"',
  range: 'hexes, 0 or more',
  seconds: 'seconds of game time, 0 or more; a sentence shows 90 as "1 min 30 s"',
  people: GROUP('person', 'people'),
  vehicles: GROUP('vehicle'),
  buildings: GROUP('building'),
  animals: GROUP('animal'),
  newPeople: NEW_GROUP('person', 'people'),
  newPeopleOrKeep: `${NEW_GROUP('person', 'people')}; or "keep": counted without regrouping`,
  newVehicles: NEW_GROUP('vehicle'),
  newBuildings: NEW_GROUP('building'),
  newAnimals: NEW_GROUP('animal'),
  rule: 'a rule id "r<n>"',
  text: 'a text id "t<n>", or its words inline: {"<language>": "..."} in the map\'s languages',
  page: 'a briefing page id "pg<n>"',
  tribute: 'a tribute id "tr<n>"',
  signal: 'a signal id "sg<n>"',
  map: 'a sub-map id "s<n>", or {"campaign": n, "mission": n} for a separate map',
  separateMap: '{"campaign": n, "mission": n}',
  stance: '"friend", "neutral" or "enemy"',
  personTraits: 'a list of person trait names, [] for none (search in "traits")',
  animalTraits: 'a list of animal trait names, [] for none (search in "traits")',
  chestContents: 'a list of chest content names (search in "traits")',
  buildingTrait: 'one building trait name (search in "traits")',
  flag: 'true or false',
  integer: 'a whole number of either sign',
  count: 'a whole number, 0 or more',
  atLeastOne: 'a whole number, 1 or more',
  limit: 'a whole number 1 or more, or "all"',
  weather: '"rain" or "snow"',
  density: `0..${WEATHER_DENSITY_MAX} in steps of ${WEATHER_DENSITY_STEP}; 0 clears the weather; a sentence shows it as a percent, the value / ${WEATHER_DENSITY_STEP}`,
  landscapeSize: `0..${LANDSCAPE_SIZE_MAX}; 0 clears the point`,
  marker: `a screen marker slot 0..${MISSION_GUI_MARKERS - 1}`,
  infoLine: `an info line 0..${MISSION_INFO_LINES - 1}, from the top; a sentence counts it from 1, so 0 reads "info line 1"`,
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
