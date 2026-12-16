import { nodeOfPosition } from '@open-northland/sim';
import { type ChestRewardNaming, chestRewardLabel } from '@open-northland/world/game/chest-reward';
import {
  chestContentsOf,
  chestKindOf,
  placedPositionOf,
  type SnapshotEntity,
} from '@open-northland/world/game/snapshot/index';
import { type ChestScriptNaming, chestScriptParts } from './chest-script.js';

export interface ChestContentsNaming extends ChestScriptNaming, ChestRewardNaming {}

/** What a closed chest hands out when opened, as one line: its chest type's reward, then what the map
 *  script does for it; null for an entity that is no closed chest, or one that hands out nothing. */
export function chestContentsLabel(naming: ChestContentsNaming, chest: SnapshotEntity): string | null {
  const kind = chestKindOf(chest);
  const contents = chestContentsOf(chest);
  const position = placedPositionOf(chest);
  if (kind === undefined || contents === undefined || position === undefined) return null;
  const reward = chestRewardLabel(naming, kind, contents);
  const parts = [
    ...(reward === null ? [] : [reward]),
    ...chestScriptParts(naming, nodeOfPosition(position.x, position.y)),
  ];
  return parts.length === 0 ? null : parts.join(' · ');
}
