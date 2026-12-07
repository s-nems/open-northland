import { AiOrder, type MapAiStateData } from '../../components/index.js';
import type { Entity, World } from '../../ecs/world.js';
import type { TerrainGraph } from '../../nav/terrain/index.js';
import { takeCensus } from '../ai-shared/military/census.js';
import { type TowerCrewRule, towerPostOrders } from '../ai-shared/military/defence/index.js';
import type { Raider } from '../ai-shared/military/defence/threat.js';
import { plannedTowerCrew } from '../ai-shared/military/ownership.js';
import { marchingMen } from '../ai-shared/military/settlement-defence.js';
import { ownedBuildings } from '../ai-shared/seat-roster.js';
import type { SystemContext } from '../context.js';
import { withdrawAiEntityOrder } from '../orders/ai-lifecycle.js';
import { voyageMembers } from './landing.js';

/**
 * The archers the seat's towers want while a `manTowers` task of its plan holds, out of every free one
 * but the men a landing takes aboard, band members among them, and those its own military planning
 * marches; null while none holds. The program
 * leaves them off its list before its bands share it, so the towers are manned first, and a man they
 * take off a band stops where he stands. The settlement defence posts them.
 */
export function plannedArchers(
  world: World,
  ctx: SystemContext,
  terrain: TerrainGraph,
  seat: number,
  program: Pick<MapAiStateData, 'tasks' | 'soldiers'>,
  rule: TowerCrewRule,
  raiders: () => readonly Raider[],
): ReadonlySet<Entity> | null {
  const planned = plannedTowerCrew(world, ctx, seat);
  if (planned === null) return null;
  const aboard = voyageMembers(program.tasks);
  // The men the settlement defence would not post either, so a claim is one it fills.
  const marching = marchingMen(world, seat, rule === 'computer-player');
  const free = takeCensus(world, ctx, seat).ready.filter(
    (entity) => !aboard.has(entity) && !marching.has(entity),
  );
  const owned = ownedBuildings(world, seat);
  const manned = towerPostOrders(world, ctx, terrain, owned, free, rule, planned, raiders).claimed;
  for (const record of program.soldiers) {
    if (!manned.has(record.entity) || record.task === null) continue;
    if (world.tryGet(record.entity, AiOrder)?.source === 'map-ai')
      withdrawAiEntityOrder(world, ctx, record.entity);
  }
  return manned;
}
