import type { Command } from '../../core/commands/index.js';
import type { World } from '../../ecs/world.js';
import type { SystemContext } from '../context.js';
import { setStoreShared } from '../stores/index.js';

/** Open a storehouse to an ally or close it again - see the command doc. */
export function setStoreSharing(
  world: World,
  ctx: SystemContext,
  command: Extract<Command, { kind: 'setStoreSharing' }>,
): void {
  setStoreShared(world, ctx, command.building, command.player, command.other, command.shared);
}
