import type { TerrainEntities } from '@open-northland/data';
import { positionOfNode, type WorldSnapshot } from '@open-northland/sim';
import { isWildlife, type SnapshotEntity, settlerTribeOf } from '@open-northland/world/game/snapshot/index';

type AnimalRecord = Pick<NonNullable<TerrainEntities['animals']>[number], 'hx' | 'hy' | 'species'>;

/**
 * `entities` with each animal on the node its record stores. A match's start pushes an animal off a node
 * a tree, a rock or another animal takes; the editor draws it where the map stores it, so finding, erasing
 * and Alt + click meet it where it shows. The build makes one animal a record, a species' in the order of
 * its records, so a species whose animals and records differ in count keeps the match's places.
 */
export function animalsOnStoredNodes(
  entities: WorldSnapshot['entities'],
  records: readonly AnimalRecord[],
  tribeOf: (species: string) => number | undefined,
): WorldSnapshot['entities'] {
  const recordsOf = new Map<number, AnimalRecord[]>();
  for (const record of records) {
    const tribe = tribeOf(record.species);
    if (tribe === undefined) continue;
    const own = recordsOf.get(tribe);
    if (own === undefined) recordsOf.set(tribe, [record]);
    else own.push(record);
  }
  const animalsOf = new Map<number, SnapshotEntity[]>();
  for (const entity of entities) {
    const tribe = isWildlife(entity) ? settlerTribeOf(entity) : undefined;
    if (tribe === undefined) continue;
    const own = animalsOf.get(tribe);
    if (own === undefined) animalsOf.set(tribe, [entity]);
    else own.push(entity);
  }
  const stored = new Map<number, AnimalRecord>();
  for (const [tribe, animals] of animalsOf) {
    const own = recordsOf.get(tribe);
    if (own?.length !== animals.length) continue;
    const byId = [...animals].sort((a, b) => a.id - b.id);
    for (const [at, animal] of byId.entries()) {
      const record = own[at];
      if (record !== undefined) stored.set(animal.id, record);
    }
  }
  if (stored.size === 0) return entities;
  return entities.map((entity) => {
    const record = stored.get(entity.id);
    return record === undefined
      ? entity
      : { ...entity, components: { ...entity.components, Position: positionOfNode(record.hx, record.hy) } };
  });
}
