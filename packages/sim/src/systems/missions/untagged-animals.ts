import { AnimalForm, isWildlife, MissionObjectId, Person, Settler } from '../../components/index.js';
import { insertSortedById, ownId, removeSortedById } from '../../core/sorted-id.js';
import type { ChangeFeed, Entity, World } from '../../ecs/world.js';

/** The stores whose membership decides whether a unit is an animal never given a mission object id. */
const DECIDING_STORES = [Settler, Person, MissionObjectId, AnimalForm];

interface UntaggedAnimals {
  readonly feed: ChangeFeed;
  readonly animals: Entity[];
}

const lists = new WeakMap<World, UntaggedAnimals>();

/**
 * The animals never given a mission object id, ascending by entity id: what an animal line of id 0
 * names. An animal shares the settler store with every human, so the list replays the changes of the
 * stores that decide it and a lookup costs the units that changed, not the population. Shared: never
 * mutate it; derived from component state alone.
 */
export function untaggedAnimals(world: World): readonly Entity[] {
  let list = lists.get(world);
  if (list === undefined) {
    list = { feed: world.watchChanges(DECIDING_STORES, []), animals: derive(world) };
    lists.set(world, list);
    world.registerCacheVerifier('untaggedAnimals', () => {
      const held = untaggedAnimals(world);
      const fresh = derive(world);
      return held.length === fresh.length && held.every((e, i) => e === fresh[i])
        ? []
        : ['untaggedAnimals is stale'];
    });
  }
  const { animals } = list;
  const lost = list.feed.drain((e) => {
    removeSortedById(animals, e, ownId);
    if (isUntaggedAnimal(world, e)) insertSortedById(animals, e, ownId);
  });
  if (lost) {
    animals.length = 0;
    for (const e of derive(world)) animals.push(e);
  }
  return animals;
}

function derive(world: World): Entity[] {
  return world.canonicalQuery(Settler).filter((e) => isUntaggedAnimal(world, e));
}

function isUntaggedAnimal(world: World, e: Entity): boolean {
  return (isWildlife(world, e) || world.has(e, AnimalForm)) && !world.has(e, MissionObjectId);
}
