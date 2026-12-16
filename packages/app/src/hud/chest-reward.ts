import type { UiString } from '@open-northland/content/gui/gfx';
import { countedLabel, creatureName, goodLabel } from '@open-northland/content/labels';
import type { ChestKind, ContentSet } from '@open-northland/data';
import { systems } from '@open-northland/sim';
import { vehicleLabel } from '../game/technology.js';
import { jobDisplayName } from './details-panel/model/context.js';
import { paperLabel } from './tool-panel/paper-label.js';

/** What a chest type's reward is named by. */
export interface ChestRewardNaming {
  readonly content: ContentSet;
  readonly uiString: UiString;
  readonly buildingLabel: (typeId: number) => string | undefined;
  /** Whether the game bans papers, so a chest hands out none. */
  readonly papersBanned: () => boolean;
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
