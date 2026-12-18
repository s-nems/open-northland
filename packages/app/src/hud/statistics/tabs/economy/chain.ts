import { BUILDING_KIND, type ContentSet } from '@open-northland/data';

/** Where a good comes from and goes to, by the content's recipes and houses. */
export interface GoodLinks {
  /** Every good a recipe making this good spends, in content order. */
  readonly inputs: readonly number[];
  /** Every good a recipe spending this good makes. */
  readonly outputs: readonly number[];
  /** The building types that make it: by recipe, by filling their own shelf, or as a gathering hut. */
  readonly producers: readonly number[];
  /** The jobs posted at houses that are not gathering huts (a storehouse, a workshop's collector)
   *  that bring it in off the map. */
  readonly gatherers: readonly number[];
  /** The building types whose recipes spend it. */
  readonly consumers: readonly number[];
  /** Some building is raised with it. */
  readonly buildsWith: boolean;
}

const NO_LINKS: GoodLinks = {
  inputs: [],
  outputs: [],
  producers: [],
  gatherers: [],
  consumers: [],
  buildsWith: false,
};

export interface EconomyIndex {
  linksOf(goodType: number): GoodLinks;
}

function pushOnce(map: Map<number, number[]>, key: number, value: number): void {
  const list = map.get(key);
  if (list === undefined) map.set(key, [value]);
  else if (!list.includes(value)) list.push(value);
}

/** The links of every good of `content`. `gathers` names the goods a job brings in off the map
 *  (`systems.jobGatherGoods`). */
export function economyIndex(
  content: Pick<ContentSet, 'buildings'>,
  gathers: (jobType: number) => readonly number[],
): EconomyIndex {
  const inputs = new Map<number, number[]>();
  const outputs = new Map<number, number[]>();
  const producers = new Map<number, number[]>();
  const gatherers = new Map<number, number[]>();
  const consumers = new Map<number, number[]>();
  const builds = new Set<number>();
  for (const building of content.buildings) {
    for (const good of building.produces) pushOnce(producers, good, building.typeId);
    // A gathering hut is a workplace without recipes: its posts' harvest is what the house makes.
    const hut = building.kind === BUILDING_KIND.workplace && building.recipes.length === 0;
    for (const post of building.workers) {
      if (post.count === 0) continue;
      for (const good of gathers(post.jobType)) {
        if (hut) pushOnce(producers, good, building.typeId);
        else pushOnce(gatherers, good, post.jobType);
      }
    }
    for (const recipe of building.recipes) {
      for (const made of recipe.outputs) {
        pushOnce(producers, made.goodType, building.typeId);
        for (const spent of recipe.inputs) {
          if (spent.goodType === made.goodType) continue;
          pushOnce(inputs, made.goodType, spent.goodType);
          pushOnce(outputs, spent.goodType, made.goodType);
        }
      }
      for (const spent of recipe.inputs) pushOnce(consumers, spent.goodType, building.typeId);
    }
    for (const cost of building.construction) builds.add(cost.goodType);
  }
  const cache = new Map<number, GoodLinks>();
  return {
    linksOf(goodType) {
      let links = cache.get(goodType);
      if (links === undefined) {
        links = {
          inputs: inputs.get(goodType) ?? NO_LINKS.inputs,
          outputs: outputs.get(goodType) ?? NO_LINKS.outputs,
          producers: producers.get(goodType) ?? NO_LINKS.producers,
          gatherers: gatherers.get(goodType) ?? NO_LINKS.gatherers,
          consumers: consumers.get(goodType) ?? NO_LINKS.consumers,
          buildsWith: builds.has(goodType),
        };
        cache.set(goodType, links);
      }
      return links;
    },
  };
}
