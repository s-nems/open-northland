import type { ContentSet } from '@open-northland/data';
import type { GoodAmount, Production } from '@open-northland/editor-agent/ports';

interface Typed {
  readonly id: string;
  readonly typeId: number;
}

/**
 * What each building type of `content` makes, one recipe per product with the goods a cycle takes, and
 * the jobs of its worker slots, by the type's id; undefined for a type that makes nothing.
 */
export function buildingProduction(content: ContentSet): (houseType: string) => Production | undefined {
  const slugOf = (rows: readonly Typed[]) => new Map(rows.map((row) => [row.typeId, row.id]));
  const goods = slugOf(content.goods);
  const jobs = slugOf(content.jobs);
  const amounts = (rows: readonly { readonly goodType: number; readonly amount: number }[]): GoodAmount[] =>
    rows.flatMap(({ goodType, amount }) => {
      const good = goods.get(goodType);
      return good === undefined ? [] : [{ good, amount }];
    });
  const byType = new Map<string, Production>();
  for (const building of content.buildings) {
    const recipes = building.recipes
      .map((recipe) => ({ makes: amounts(recipe.outputs), needs: amounts(recipe.inputs) }))
      .filter((recipe) => recipe.makes.length > 0);
    if (recipes.length === 0) continue;
    const workers = building.workers.flatMap((slot) => jobs.get(slot.jobType) ?? []);
    byType.set(building.id, { recipes, jobs: [...new Set(workers)] });
  }
  return (houseType) => byType.get(houseType);
}
