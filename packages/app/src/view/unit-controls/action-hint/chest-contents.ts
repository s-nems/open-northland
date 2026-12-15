import type { ChestKind } from '@open-northland/data';
import { nodeOfPosition, systems } from '@open-northland/sim';
import {
  chestContentsOf,
  chestKindOf,
  placedPositionOf,
  type SnapshotEntity,
} from '../../../game/snapshot/index.js';
import { vehicleLabel } from '../../../game/technology.js';
import { jobDisplayName } from '../../../hud/details-panel/model/context.js';
import { paperLabel } from '../../../hud/tool-panel/paper-label.js';
import { type ChestScriptNaming, chestScriptParts } from './chest-script.js';
import { countedLabel, goodLabel } from './counted-label.js';
import { creatureName } from './nature-name.js';

/** What a chest type's reward is named by. */
export interface ChestRewardNaming extends Pick<ChestScriptNaming, 'content' | 'uiString'> {
  readonly buildingLabel: (typeId: number) => string | undefined;
  /** Whether the game bans papers, so a chest hands out none. */
  readonly papersBanned: () => boolean;
}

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

/** What chest type `contents` in a `kind` chest hands out, or null when the sim's table names nothing
 *  for it (a campaign chest whose script pays instead). */
export function chestRewardLabel(
  naming: ChestRewardNaming,
  kind: ChestKind,
  contents: number,
): string | null {
  const { content } = naming;
  const paperNaming = {
    uiString: naming.uiString,
    buildingLabel: naming.buildingLabel,
    jobLabel: (jobType: number) => jobDisplayName(content, jobType),
    goodLabel: (goodType: number) => goodLabel(content, goodType),
  };
  const reward = systems.resolveChestReward(content, kind, contents);
  switch (reward.kind) {
    case 'goods':
      return countedLabel(goodLabel(content, reward.goodType), reward.amount);
    case 'paper':
      return naming.papersBanned() ? null : paperLabel(reward.paper, paperNaming);
    case 'workshop':
      // Banned, the workshop paper's settler still stands up.
      return naming.papersBanned()
        ? jobDisplayName(content, reward.jobType)
        : paperLabel(reward.paper, paperNaming);
    case 'settlers':
      return countedLabel(jobDisplayName(content, reward.jobType), reward.count);
    case 'animals':
      return countedLabel(creatureName(content, reward.tribe), reward.count);
    case 'vehicle':
      return vehicleLabel(content, reward.vehicleType) ?? `#${reward.vehicleType}`;
    case 'nothing':
      return null;
  }
}
