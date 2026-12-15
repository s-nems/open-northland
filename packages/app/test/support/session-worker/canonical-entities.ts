import { componentsAtTick, type WorldSnapshot } from '@open-northland/sim';

/** Component records in name order: the mirror appends a component an entity gains, the sim does not. A
 *  walker's Position is where it stands at the snapshot's tick, which views taken at other moments anchor
 *  on other ticks of its leg. */
export function canonicalEntities(snapshot: WorldSnapshot): string {
  return JSON.stringify(
    snapshot.entities.map((entity) => ({
      id: entity.id,
      components: Object.fromEntries(
        Object.entries(componentsAtTick(entity.components, snapshot.tick)).sort(([a], [b]) =>
          a < b ? -1 : a > b ? 1 : 0,
        ),
      ),
    })),
  );
}
