import type {
  attackWaves,
  attitudeChange,
  chestReward,
  defeatOnDeath,
  followUp,
  meeting,
  objective,
  openingBriefing,
  reinforcements,
  subMapTrip,
  takeOver,
  tributeReward,
  victory,
  weatherChange,
} from '@open-northland/editor/rules';
import { LIGHT_MOODS, MAX_WAVES, MIN_WAVE_SECONDS } from '@open-northland/editor/rules';
import type { CatalogueEntry } from './entry.js';
import { valueKey } from './values.js';

/** The shapes recipe parameters share, explained once per response. */
type RecipeType =
  | 'place'
  | 'group'
  | 'page'
  | 'trigger'
  | 'reward'
  | 'outcome'
  | 'ask'
  | 'troop'
  | 'taken'
  | 'sky';

const recipeKey = (type: RecipeType): string => `recipe:${type}`;

const LIGHTS = Object.keys(LIGHT_MOODS)
  .map((mood) => JSON.stringify(mood))
  .join('|');

/** What each shared shape takes. */
const RECIPE_TYPES: { readonly [T in RecipeType]: string } = {
  place:
    'place: {"held": "<place id>"} for a place the map has, or {"place": {"kind": "point"|"area"|"square", "hx": n, "hy": n, "range": n}, "label": "..."} for a new one; a point has no range',
  group:
    'group: {"held": "g<n>"}, or {"label": "...", "members": ["u<n>", ...]} for a new group of placed units',
  page: 'page: {"held": "pg<n>"}, or {"title": "...", "body": "..."} for a new briefing page',
  trigger:
    'trigger: {"kind": "start"} | {"kind": "time", "seconds": n} | {"kind": "rule", "rule": "r<n>"} | {"kind": "met", "player": seat, "other": seat} | {"kind": "reached", "who": {"seat": n} or {"group": group}, "area": place} | {"kind": "tribute", "tribute": "tr<n>"} | {"kind": "died", "people": group} | {"kind": "defeated", "player": seat}',
  reward:
    'reward: {"kind": "goods", "good": good, "amount": n} | {"kind": "units", "tribe": tribe, "job": job, "amount": n, "point": place} | {"kind": "vehicle", "tribe": tribe, "vehicleType": vehicleType, "point": place} | {"kind": "unlock", "tribe": tribe, "thing": {"kind": "house", "houseType": ...} or {"kind": "job", "job": ...} or {"kind": "good", "good": ...}} | {"kind": "reveal", "area": place|"wholeMap"} | {"kind": "attitude", "other": seat, "stance": stance}',
  outcome:
    'outcome: {"reveal": {"player": seat, "area": place|"wholeMap"} or null, "next": "r<n>" (a rule off at the start with an objective text) or null, "page": page or null}; a recipe names which parts it takes',
  ask: 'ask: {"kind": "goods", "good": good, "amount": n, "area": place} | {"kind": "build", "houseType": houseType, "amount": n} | {"kind": "people", "amount": n} | a trigger of kind reached, tribute, defeated, met or died',
  troop:
    'troop: {"job": job, "amount": n, "arming"?: [good, ...]}: men of one job and the goods each gets as he comes',
  taken:
    'taken: {"kind": "all", "village": seat} | {"kind": "area", "village": seat, "area": place} | {"kind": "people", "group": group} | {"kind": "vehicles", "group": group}',
  sky: `sky: {"kind": "rain"|"snow", "density": density} | {"kind": "clear"}; light: ${LIGHTS}`,
};

export const RECIPE_LEGEND: ReadonlyMap<string, string> = new Map(
  (Object.keys(RECIPE_TYPES) as RecipeType[]).map((type) => [recipeKey(type), RECIPE_TYPES[type]]),
);

/** Every parameter of a recipe's values, each with its type and meaning. */
type Params<Values> = { readonly [K in keyof Values]-?: string };

interface RecipeDoc<Values> {
  readonly purpose: string;
  readonly params: Params<Values>;
  readonly types: readonly RecipeType[];
}

type ValuesOf<F> = F extends (map: never, subMap: never, values: infer V, names: never) => unknown
  ? V
  : never;
const doc = <F>(text: RecipeDoc<ValuesOf<F>>): RecipeDoc<ValuesOf<F>> => text;

/** The recipes the agent may run, by the editor's name: every one but the two that lay landscape
 *  objects. */
export const RECIPE_NAMES = [
  'openingBriefing',
  'objective',
  'victory',
  'followUp',
  'defeatOnDeath',
  'reinforcements',
  'takeOver',
  'attackWaves',
  'tributeReward',
  'meeting',
  'attitudeChange',
  'weatherChange',
  'subMapTrip',
  'chestReward',
] as const;
export type RecipeName = (typeof RECIPE_NAMES)[number];

/** Each recipe's documentation, its parameters held by the compiler to the recipe's own. */
const RECIPES: { readonly [N in RecipeName]: RecipeDoc<Readonly<Record<string, unknown>>> } = {
  openingBriefing: doc<typeof openingBriefing>({
    purpose: 'The player starts with a briefing page and the main objective in the mission book.',
    params: {
      page: 'page, shown at the start',
      objective: 'text, the main objective, listed until the match is won; "" for none',
      after:
        '{reveal, next} of an outcome: the area revealed at the start and the first objective switched on',
    },
    types: ['page', 'outcome', 'place'],
  }),
  objective: doc<typeof objective>({
    purpose:
      'An objective to meet: bring goods, build, grow, reach, pay, defeat or meet; then a reward and what follows.',
    params: {
      player: 'seat, who must meet it',
      text: 'text, the objective in the mission book; "" lists none',
      active: 'true|false, waits from the start, else once another rule switches it on',
      ask: 'ask, what it asks',
      reward: 'reward|null, what the player gets once it is met',
      after: '{next, page} of an outcome',
    },
    types: ['ask', 'reward', 'outcome', 'place', 'group', 'page'],
  }),
  victory: doc<typeof victory>({
    purpose: 'A player wins once the trigger holds.',
    params: { winner: 'seat', trigger: 'trigger', page: 'page|null, shown before the win' },
    types: ['trigger', 'page', 'place', 'group'],
  }),
  followUp: doc<typeof followUp>({
    purpose:
      'Once the trigger holds (a time, a player out, a group dead and more): a page, a revealed area or the next objective.',
    params: { trigger: 'trigger', after: 'outcome, at least one part filled' },
    types: ['trigger', 'outcome', 'place', 'group', 'page'],
  }),
  defeatOnDeath: doc<typeof defeatOnDeath>({
    purpose: 'A player loses once a story character dies.',
    params: {
      hero: 'group, the character',
      loser: 'seat',
      page: 'page|null, shown before the defeat',
    },
    types: ['group', 'page'],
  }),
  reinforcements: doc<typeof reinforcements>({
    purpose: 'A player gets troops during the match, by land or by ship.',
    params: {
      player: 'seat',
      tribe: "tribe, of the men and the ship, by default the seat's own",
      troops: 'troop list',
      arrival: 'place (point), where the men appear, or where the ship moors',
      ship: '{"vehicleType": ..., "seats": n, "at": place, "board": place}|null, null by land',
      trigger: 'trigger',
      camera: 'true|false, the camera moves to the arrival point',
      page: 'page|null, shown after',
    },
    types: ['troop', 'trigger', 'place', 'page', 'group'],
  }),
  takeOver: doc<typeof takeOver>({
    purpose:
      'A player takes over another seat whole, what it has in an area, a group of people or its vehicles.',
    params: {
      taken: 'taken, what changes hands',
      player: 'seat, who takes it over',
      trigger: 'trigger',
      after: '{next, page} of an outcome',
    },
    types: ['taken', 'trigger', 'outcome', 'place', 'group', 'page'],
  }),
  attackWaves: doc<typeof attackWaves>({
    purpose:
      'A seat gets troops at set times or after each wave died, and sends them out or keeps them where they appear.',
    params: {
      attacker: 'seat',
      tribe: "tribe, by default the attacker's own",
      troops: 'troop list, every wave brings the same',
      spawn: 'place (point), where each wave appears',
      target: 'place (point)|null, where it marches; null stays',
      group: 'group, the wave joins it',
      first: 'seconds, when the first wave comes',
      pace: '"time"|"died", the next waves come every interval, or once the wave before died',
      interval: `seconds between waves on time, at least ${MIN_WAVE_SECONDS}`,
      waves: `1..${MAX_WAVES} or "endless"`,
    },
    types: ['troop', 'place', 'group'],
  }),
  tributeReward: doc<typeof tributeReward>({
    purpose: 'A player pays a tribute and gets a reward for it.',
    params: {
      buyer: 'seat, who pays',
      seller: 'seat, in whose row of the diplomacy window it stands',
      text: 'text, what the tribute says',
      price: '[{"good": good, "amount": n}, ...]',
      reward: 'reward',
      repeat: 'true|false, opens again after each payment',
      trigger: 'trigger, when it opens',
    },
    types: ['reward', 'trigger', 'place', 'group'],
  }),
  meeting: doc<typeof meeting>({
    purpose: 'Once two players meet: a page, a revealed area, the next objective and perhaps a tribute.',
    params: {
      player: 'seat',
      other: 'seat, the one met',
      after: 'outcome',
      tribute: '{text, price, reward, repeat}|null, a tribute the player pays the one met',
    },
    types: ['outcome', 'reward', 'place', 'page'],
  }),
  attitudeChange: doc<typeof attitudeChange>({
    purpose: 'Two players change their attitude toward each other, both ways.',
    params: {
      player: 'seat',
      other: 'seat',
      stance: 'stance',
      trigger: 'trigger',
      lock: 'true|false, they can change it no more afterwards',
      page: 'page|null, shown after',
    },
    types: ['trigger', 'page', 'place', 'group'],
  }),
  weatherChange: doc<typeof weatherChange>({
    purpose: 'Rain, snow or another light over the map, for good or for a while.',
    params: {
      sky: 'sky|null, null keeps the weather',
      where: 'place (square)|"wholeMap"',
      light: 'a light mood|null, null keeps the light',
      trigger: 'trigger',
      seconds: 'seconds|null, how long before it clears; null for good',
    },
    types: ['sky', 'trigger', 'place', 'group'],
  }),
  subMapTrip: doc<typeof subMapTrip>({
    purpose: 'Someone enters a sub-map by an area and comes back by its exit.',
    params: {
      who: '{"seat": n} or {"group": group}, who enters',
      entrance: 'place (area) of the shown map',
      subMap: 'sub-map id "s<n>"',
      player: 'seat, whose people leave the sub-map',
      exit: 'area id "a<n>" of the sub-map',
    },
    types: ['place', 'group'],
  }),
  chestReward: doc<typeof chestReward>({
    purpose: 'Opening a chest gives the reward chosen.',
    params: {
      at: '{"hx": n, "hy": n}, the node of the chest',
      chest:
        '{"name": landscape, "stands": true|false, "full": true|false}, the chest standing there, or the one laid there',
      player: 'seat, who gets the reward',
      reward: 'reward|null',
      after: '{next, page} of an outcome',
    },
    types: ['reward', 'outcome', 'place', 'page'],
  }),
};

/** The recipes that lay landscape objects, which the agent may not run. */
export const EXCLUDED_RECIPES = ['openPath', 'animalLair'] as const;

export function recipeEntries(): readonly CatalogueEntry[] {
  return RECIPE_NAMES.map((name) => {
    const recipe = RECIPES[name];
    const params = Object.entries(recipe.params);
    return {
      section: 'recipes',
      name,
      signature: `{${params.map(([param, text]) => `${param}: ${text}`).join('; ')}}`,
      sentence: recipe.purpose,
      example: null,
      notes: [],
      terms: ['recipe', ...params.map(([param]) => param), ...recipe.types],
      legend: [...recipe.types.map(recipeKey), valueKey('seat')],
    };
  });
}
