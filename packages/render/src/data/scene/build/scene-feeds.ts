import {
  bucketedWhere,
  type EntitySnapshot,
  indexesOf,
  type SnapshotIndexSpec,
  type TileBox,
  type WorldSnapshot,
} from '@open-northland/sim';
import { classify } from '../snapshot-readers/index.js';
import { isSelfContainedKind } from './item-memo.js';

/**
 * The per-change feeds an incremental scene build reads: which entities a delta touched, and where the
 * entities stand whose draw items must be built afresh each build.
 */

/** The ids of the self-contained entities (`SceneItemMemo`'s kinds, before or after the change) added,
 *  removed or replaced since a build last cleared it. A log rather than a view, so it differs from a
 *  fresh walk by design. */
export interface TouchedIds {
  readonly ids: Set<number>;
}

/** Markers of the kinds that change most per tick, none of them self-contained: a touched walker is
 *  rejected before a full classify. */
const MOVER_MARKERS = ['Settler', 'Projectile', 'Vehicle', 'Building'] as const;

function selfContained(entity: EntitySnapshot): boolean {
  const components = entity.components;
  for (const marker of MOVER_MARKERS) if (marker in components) return false;
  const kind = classify(components);
  return kind !== null && isSelfContainedKind(kind, 'DeliveryFlag' in entity.components);
}

function log(state: TouchedIds, entity: EntitySnapshot): void {
  if (selfContained(entity)) state.ids.add(entity.id);
}

const TOUCHED: SnapshotIndexSpec<TouchedIds> = {
  name: 'scene touched ids',
  empty: () => ({ ids: new Set() }),
  add: log,
  remove: log,
  replace: (state, previous, next) => {
    if (selfContained(previous) || selfContained(next)) state.ids.add(next.id);
  },
  differs: () => null,
};

/** The touch log over `snapshot`'s lineage. A new object means a new lineage (a rebuilt mirror, a
 *  snapshot taken straight off a simulation), whose log names every entity. */
export function touchedIdsOf(snapshot: WorldSnapshot): TouchedIds {
  return indexesOf(snapshot).get(TOUCHED);
}

/** Whether a scene build re-emits `entity` every build: a drawable whose item reads more than its own
 *  components. */
function rebuiltEachBuild(entity: EntitySnapshot): boolean {
  const kind = classify(entity.components);
  return kind !== null && !isSelfContainedKind(kind, 'DeliveryFlag' in entity.components);
}

/** The positioned entities that are not self-contained kinds: what an incremental build queries instead
 *  of every positioned entity. Its reads are what `classify` reads. */
const REBUILT_POSITIONS = bucketedWhere(
  rebuiltEachBuild,
  'scene rebuilt positions',
  {
    values: ['FishSwarm'],
    presence: [
      'Projectile',
      'Vehicle',
      'Building',
      'Palisade',
      'RoadSite',
      'FishSwarm',
      'Resource',
      'BerryBush',
      'Chest',
      'OpenedChest',
      'Stump',
      'Signpost',
      'Settler',
      'DeliveryFlag',
      'GroundDrop',
      'Stockpile',
    ],
  },
  'most',
);

/** {@link REBUILT_POSITIONS} written over `out` from index 0, returning the count. */
export function collectRebuiltPositioned(
  snapshot: WorldSnapshot,
  box: TileBox,
  out: EntitySnapshot[],
): number {
  return indexesOf(snapshot).get(REBUILT_POSITIONS).collect(box, out);
}
