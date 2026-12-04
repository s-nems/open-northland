import type { ContentSet, Recipe } from '@open-northland/data';
import { productionCostFactor, STANDARD_RULE_FACTOR } from '../../components/index.js';
import { mergedRecipes, recipeProductTables } from '../../core/content-index/production.js';
import { type ContentIndex, contentIndex } from '../../core/content-index.js';
import type { World } from '../../ecs/world.js';

// The host's production cost match rule, which the original does not have: at factor N every workshop
// recipe, breeding included, takes N times each input, while its product, batch time and tool wear stay
// as they are. A vehicle good's recipe is left alone: its yard site charges the house's construction
// bill, which the building cost rule scales.

/** The recipe tables a world runs, by the content index's keys. */
export type RecipeTables = Pick<ContentIndex, 'recipeByProductByBuilding' | 'mergedRecipeByBuilding'>;

interface ScaledTables extends RecipeTables {
  /** Per building type and input good, the most one batch of its recipes takes. */
  readonly batchInputByBuilding: ReadonlyMap<number, ReadonlyMap<number, number>>;
}

/** The scaled tables of each content set, per production cost factor. */
const scaledTables = new WeakMap<ContentSet, Map<number, ScaledTables>>();

/**
 * Every workshop recipe as `world` runs it: the content's, each input multiplied by the match's
 * production cost factor. The workshops, their haulers, the stores and the computer player read recipes
 * through here, so they all plan by the inputs a batch actually takes.
 */
export function recipeTablesOf(world: World, content: ContentSet): RecipeTables {
  return scaledTablesOf(content, productionCostFactor(world)) ?? contentIndex(content);
}

/** `recipe` at production cost `factor`: a fresh recipe with each input multiplied, or the recipe itself
 *  at the standard factor and for a yard-built vehicle. */
function recipeAtCost(content: ContentSet, recipe: Recipe, factor: number): Recipe {
  if (factor === STANDARD_RULE_FACTOR) return recipe;
  const product = recipe.outputs[0]?.goodType;
  if (product !== undefined && contentIndex(content).goods.get(product)?.vehicleHouse !== undefined)
    return recipe;
  return { ...recipe, inputs: recipe.inputs.map((input) => ({ ...input, amount: input.amount * factor })) };
}

/**
 * The most units of `goodType` one batch at a `buildingType` workshop takes under a raised production
 * cost, 0 at the standard factor. A workshop's shelf for an input holds at least that much, so a dearer
 * batch never waits for room its shelf cannot give.
 */
export function batchInputFloor(
  world: World,
  content: ContentSet,
  buildingType: number,
  goodType: number,
): number {
  const tables = scaledTablesOf(content, productionCostFactor(world));
  return tables?.batchInputByBuilding.get(buildingType)?.get(goodType) ?? 0;
}

function scaledTablesOf(content: ContentSet, factor: number): ScaledTables | null {
  if (factor === STANDARD_RULE_FACTOR) return null;
  let byFactor = scaledTables.get(content);
  if (byFactor === undefined) {
    byFactor = new Map();
    scaledTables.set(content, byFactor);
  }
  let tables = byFactor.get(factor);
  if (tables === undefined) {
    // One scaled copy per authored recipe, so the per-product and the merged tables share them.
    const scaled = new Map<Recipe, Recipe>();
    const cost = (recipe: Recipe): Recipe => {
      let held = scaled.get(recipe);
      if (held === undefined) {
        held = recipeAtCost(content, recipe, factor);
        scaled.set(recipe, held);
      }
      return held;
    };
    const recipeByProductByBuilding = recipeProductTables(content, cost);
    const batchInputByBuilding = new Map<number, ReadonlyMap<number, number>>();
    for (const [type, byProduct] of recipeByProductByBuilding) {
      const most = new Map<number, number>();
      for (const recipe of byProduct.values()) {
        for (const input of recipe.inputs) {
          most.set(input.goodType, Math.max(most.get(input.goodType) ?? 0, input.amount));
        }
      }
      batchInputByBuilding.set(type, most);
    }
    tables = {
      recipeByProductByBuilding,
      mergedRecipeByBuilding: mergedRecipes(content, cost),
      batchInputByBuilding,
    };
    byFactor.set(factor, tables);
  }
  return tables;
}
