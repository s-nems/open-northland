import { LIGHT_MOODS } from '@open-northland/editor/rules';
import {
  RECIPE_DEFS,
  RECIPE_NAMES,
  RECIPE_OP,
  REFUSED_RECIPES,
  type RecipeType,
} from '../edits/recipes/table.js';
import type { CatalogueEntry } from './entry.js';
import { valueKey } from './values.js';

export { RECIPE_NAMES, REFUSED_RECIPES, type RecipeName } from '../edits/recipes/table.js';

const recipeKey = (type: RecipeType | 'op'): string => `recipe:${type}`;

const LIGHTS = Object.keys(LIGHT_MOODS)
  .map((mood) => JSON.stringify(mood))
  .join('|');

/** What each shared shape takes, and the op every recipe is written with. */
const RECIPE_TYPES: { readonly [T in RecipeType | 'op']: string } = {
  op: `recipe op, one op of apply_edits: {"op": "${RECIPE_OP}", "recipe", "params", "folder"?: a folder id or $name = a new folder, "labels"?: names of what it makes, "as"?: "$x" names its parts "$x_rule1", "$x_point1", ..., "expand"?: true answers the batch in plain ops, applying nothing}. Its params name the batch's own $names and the parts of a recipe op before it`,
  text: 'text: a text id, a $name, or the words {"<language>": "..."} with the main language',
  place:
    'place: a place id or $name, or a new one {"node": "hx,hy", "range": n, "label"?}; a point has no range',
  group: 'group: a group id or $name, or a new one {"label"?, "members"?: [placed unit ids]}',
  page: 'page: a page id or $name, or a new one {"title": words, "body": words}',
  trigger:
    'trigger: {"kind": "start"} | {"kind": "time", "seconds"} | {"kind": "rule", "rule"} | {"kind": "met", "player", "other"} | {"kind": "reached", "who": {"seat"} or {"group"}, "area"} | {"kind": "tribute", "tribute"} | {"kind": "died", "people": group} | {"kind": "defeated", "player"}',
  reward:
    'reward: {"kind": "goods", "good", "amount"} | {"kind": "units", "job", "amount", "point", "tribe"?} | {"kind": "vehicle", "vehicleType", "point", "tribe"?} | {"kind": "unlock", "thing": {"kind": "house", "houseType"} or {"kind": "job", "job"} or {"kind": "good", "good"}, "tribe"?} | {"kind": "reveal", "area": area or "wholeMap"} | {"kind": "attitude", "other", "stance"}; tribe = the seat\'s',
  outcome:
    'outcome parts: "reveal": {"player", "area": area or "wholeMap"}; "next": a rule off at the start with an objective text, switched on and shown; "page": shown without opening the mission book',
  ask: 'ask: {"kind": "goods", "good", "amount", "area"} | {"kind": "build", "houseType", "amount"} | {"kind": "people", "amount"} | a trigger of kind reached, tribute, defeated, met or died',
  troop:
    'troop: {"job", "amount", "arming"?: [good, ...]}: men of one job and the goods each gets as he comes',
  taken:
    'taken: {"kind": "all", "village": seat} | {"kind": "area", "village", "area"} | {"kind": "people", "group"} | {"kind": "vehicles", "group"}',
  sky: `sky: {"kind": "rain"|"snow", "density": 0 to 10000 in steps of 100} | {"kind": "clear"}; light: ${LIGHTS}`,
};

export const RECIPE_LEGEND: ReadonlyMap<string, string> = new Map(
  (Object.keys(RECIPE_TYPES) as (RecipeType | 'op')[]).map((type) => [recipeKey(type), RECIPE_TYPES[type]]),
);

/** The recipe ops the catalogue's examples write, by recipe. */
export const recipeExample = (name: (typeof RECIPE_NAMES)[number]) => ({
  op: RECIPE_OP,
  recipe: name,
  params: RECIPE_DEFS[name].example,
});

export function recipeEntries(): readonly CatalogueEntry[] {
  return RECIPE_NAMES.map((name) => {
    const recipe = RECIPE_DEFS[name];
    const params = Object.entries(recipe.params);
    const labels = Object.entries(recipe.labels).map(([key, label]) => `${key} "${label}"`);
    return {
      section: 'recipes',
      name,
      signature: `{${params.map(([param, text]) => `${param}: ${text}`).join('; ')}}`,
      sentence: recipe.purpose,
      example: JSON.stringify(recipeExample(name)),
      notes: [
        recipe.prefer,
        ...recipe.limits,
        `A new folder "${recipe.folder}" by default; labels: {${labels.join(', ')}}.`,
      ],
      terms: ['recipe', ...params.map(([param]) => param), ...recipe.types],
      legend: [recipeKey('op'), ...recipe.types.map(recipeKey), valueKey('seat')],
    };
  });
}

/** The recipes of the editor the op does not run, with why. */
export const EXCLUDED_RECIPES = Object.keys(REFUSED_RECIPES);
