import { IN_SET } from '@open-northland/editor/model';
import type { NodeFactsAnswer, WorldSnapshot } from '@open-northland/sim';
import { laysRoad } from '../../stages/terrain/road-marks.js';

type Entity = WorldSnapshot['entities'][number];

/** A road shard's snapshot value, as the renderer reads it: node ids are the node lanes' indexes. */
interface Shard {
  readonly block: number;
  readonly nodes: readonly number[];
  readonly revision: number;
}

/** A built world's road network: the shard entity each road node lies in. */
export interface RoadJoin {
  readonly shardOf: ReadonlyMap<number, Entity>;
  readonly hexes: NodeFactsAnswer;
}

function shardOf(entity: Entity): Shard | null {
  const value = entity.components.RoadShard;
  if (typeof value !== 'object' || value === null) return null;
  const { block, nodes, revision } = value as Partial<Record<keyof Shard, unknown>>;
  if (typeof block !== 'number' || !Array.isArray(nodes) || typeof revision !== 'number') return null;
  return value as Shard;
}

/** The road shards of a world built with the facts `hexes`. One pass over its entities, once a build. */
export function joinRoads(snapshot: WorldSnapshot, hexes: NodeFactsAnswer): RoadJoin {
  const shards = new Map<number, Entity>();
  for (const entity of snapshot.entities) {
    const shard = shardOf(entity);
    if (shard !== null) for (const node of shard.nodes) shards.set(node, entity);
  }
  return { shardOf: shards, hexes };
}

/**
 * `snapshot` with the road the documents laid or lifted on `touched` since the world was built drawn
 * in, so a stroke shows the game's own road as it stamps: a lifted node leaves its shard, and the nodes
 * laid where the built world lets a walker stand join one shard of their own. The road network's and
 * the changed shards' counters take `revision`, which differs from every one the renderer saw, so it
 * draws the change. The same snapshot when nothing differs from the built world.
 */
export function drawRoadEdits(
  snapshot: WorldSnapshot,
  join: RoadJoin,
  roads: Uint8Array,
  touched: ReadonlySet<number>,
  revision: number,
): WorldSnapshot {
  const { facts } = join.hexes;
  const laid: number[] = [];
  const lifted = new Map<number, Set<number>>();
  for (const node of touched) {
    const shard = join.shardOf.get(node);
    const inRoad = roads[node] === IN_SET;
    if (shard === undefined && inRoad && laysRoad(facts[node] ?? 0)) laid.push(node);
    if (shard !== undefined && !inRoad) {
      let nodes = lifted.get(shard.id);
      if (nodes === undefined) {
        nodes = new Set();
        lifted.set(shard.id, nodes);
      }
      nodes.add(node);
    }
  }
  if (laid.length === 0 && lifted.size === 0) return snapshot;
  let lastId = -1;
  let networked = false;
  const entities = snapshot.entities.map((entity) => {
    lastId = Math.max(lastId, entity.id);
    const network = entity.components.RoadNetwork;
    if (typeof network === 'object' && network !== null) {
      networked = true;
      return { ...entity, components: { ...entity.components, RoadNetwork: { ...network, revision } } };
    }
    const gone = lifted.get(entity.id);
    const shard = gone === undefined ? null : shardOf(entity);
    if (gone === undefined || shard === null) return entity;
    const nodes = shard.nodes.filter((node) => !gone.has(node));
    return { ...entity, components: { ...entity.components, RoadShard: { ...shard, nodes, revision } } };
  });
  // Above every id, so the list stays in ascending id order.
  if (laid.length > 0)
    entities.push({ id: ++lastId, components: { RoadShard: { block: 0, nodes: laid, revision } } });
  // A world built without a road holds no network whose counter tells the renderer of one.
  if (!networked) entities.push({ id: ++lastId, components: { RoadNetwork: { revision } } });
  return { ...snapshot, entities };
}
