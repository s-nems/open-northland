import type { LoweredMapScript, MapDiplomacy } from '@open-northland/data';
import {
  components,
  nodeOfPosition,
  positionOfNode,
  type WorldSnapshot,
  walkLegReach,
} from '@open-northland/sim';
import { positionOf, type SnapshotEntity } from '@open-northland/world/game/snapshot/index';

/** The stance the editor's world gives a pair of seats the map makes or leaves enemies; a map's friends
 *  stay friends. */
const NO_ENEMY: MapDiplomacy['state'] = 'neutral';
const FRIEND: MapDiplomacy['state'] = 'friend';

/** What a person or an animal is drawn acting by: a swing or a shot under way, a walk, a fighter's
 *  readied stance, a turn toward what it acts on, a run. None of them is on a body as it spawns. */
const ACTING = [
  components.CurrentAtomic,
  components.AtomicClock,
  components.PathFollow,
  components.PathRequest,
  components.MoveGoal,
  components.Engagement,
  components.WalkFacing,
  components.AnimalRunning,
].map((component) => component.name);
/** The walks among them, whose walker stands back on the node it is stepping off. */
const WALKING = new Set([components.PathFollow.name, components.PathRequest.name, components.MoveGoal.name]);

/**
 * `script` with no seat an enemy of another. A match's start has run its first ticks, in which a fighter
 * near an enemy already engages it, steps up to it and swings or shoots, and a tower or a catapult opens
 * fire; the editor draws a map where nobody fights.
 */
export function withoutEnemies(script: LoweredMapScript): LoweredMapScript {
  const friends = new Set(
    script.diplomacy.filter((row) => row.state === FRIEND).map((row) => `${row.from}:${row.to}`),
  );
  const diplomacy: MapDiplomacy[] = [];
  for (let from = 0; from < components.MAX_PLAYERS; from++)
    for (let to = 0; to < components.MAX_PLAYERS; to++)
      if (from !== to) diplomacy.push({ from, to, state: friends.has(`${from}:${to}`) ? FRIEND : NO_ENEMY });
  return { ...script, diplomacy };
}

/** `entity` drawn as it spawned at `tick`, or itself where it acts in no drawn way and walks no leg. */
function atRest(entity: SnapshotEntity, tick: number): SnapshotEntity {
  const acting = ACTING.filter((name) => entity.components[name] !== undefined);
  const leg = walkLegReach(entity.components.Position) > 0;
  if (acting.length === 0 && !leg) return entity;
  const rest: Record<string, unknown> = { ...entity.components };
  for (const name of acting) delete rest[name];
  const position = positionOf(entity, tick);
  if (position !== undefined && acting.some((name) => WALKING.has(name))) {
    const { hx, hy } = nodeOfPosition(position.x, position.y);
    rest[components.Position.name] = positionOfNode(hx, hy);
  } else if (position !== undefined && leg) rest[components.Position.name] = { x: position.x, y: position.y };
  return { id: entity.id, components: rest };
}

/**
 * `entities` with every person and animal standing as it spawned: in a match's first ticks a worker or an
 * animal sets off and a fighter may still meet a wild beast, and the editor's loop, which never steps the
 * world, would play that walk or that swing on the spot for ever. A walker's leg is settled where it
 * stands at `tick`, the snapshot's.
 */
export function unitsAtRest(entities: WorldSnapshot['entities'], tick: number): WorldSnapshot['entities'] {
  return entities.map((entity) => atRest(entity, tick));
}
