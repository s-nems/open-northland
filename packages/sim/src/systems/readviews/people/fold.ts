import { type ContentSet, foldPerson, type PersonReads } from '@open-northland/data';
import { Age, Equipment, Female, Hero, Monster, type SettlerView } from '../../../components/index.js';
import { onStepCacheRelease } from '../../../ecs/step-caches.js';
import type { Entity, World } from '../../../ecs/world.js';

/**
 * The job settler `e` is played as, or without `armed` the job he holds, by the content's one fold of a
 * person (`foldPerson`) over his components, each read only when his profession folds it in.
 */
export function foldSettler(
  world: World,
  content: ContentSet,
  e: Entity,
  settler: SettlerView,
  armed: boolean,
): number | null {
  return foldPerson(content, readsOf(world), e, settler.tribe, settler.jobType, armed);
}

/** Per world, the fold's reads of a settler's components, built once so a read allocates nothing. */
const worldReads = new WeakMap<World, PersonReads<Entity>>();
/** The world asked last and its reads, so one world's reads skip the weak-map lookup. The strong
 *  references keep that world alive until another is asked or its step caches are let go. */
let lastWorld: World | undefined;
let lastReads: PersonReads<Entity> | undefined;
onStepCacheRelease((key) => {
  if (key !== lastWorld) return;
  lastWorld = undefined;
  lastReads = undefined;
});

function readsOf(world: World): PersonReads<Entity> {
  if (world === lastWorld && lastReads !== undefined) return lastReads;
  let reads = worldReads.get(world);
  if (reads === undefined) {
    reads = {
      weaponGood: (e) => world.tryGet(e, Equipment)?.weapon?.goodType,
      stage: (e) => world.tryGet(e, Age)?.stage,
      female: (e) => world.has(e, Female),
      hero: (e) => world.tryGet(e, Hero)?.hero,
      species: (e) => world.tryGet(e, Monster)?.species,
    };
    worldReads.set(world, reads);
  }
  lastWorld = world;
  lastReads = reads;
  return reads;
}
