import { Stance } from '../../../components/index.js';
import type { PlayerCommand } from '../../../core/commands/index.js';
import type { Entity, World } from '../../../ecs/world.js';

/** The order that puts `e` into the stance `mode`, none for a man already in it. */
export function stanceOrder(world: World, e: Entity, mode: number): PlayerCommand[] {
  return world.tryGet(e, Stance)?.mode === mode ? [] : [{ kind: 'setStance', entity: e, mode }];
}
