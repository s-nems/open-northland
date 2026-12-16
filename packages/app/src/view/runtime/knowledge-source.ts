import { loadObjectHelp } from '@open-northland/content/gui/gfx';
import type { ContentSet } from '@open-northland/data';
import { currentLocale } from '@open-northland/i18n';
import type { UnlockKind, UnlockStatus, WorldSnapshot } from '@open-northland/sim';
import type { GoodIconPainter } from '@open-northland/ui/parts/good-slot';
import { discoveryProgressOf } from '@open-northland/world/game/technology';
import { createKnowledgeSettlement } from '../../hud/knowledge/settlement.js';
import type { KnowledgeSource } from '../../hud/tool-panel/index.js';

export interface KnowledgeSourceDeps {
  readonly content: ContentSet;
  readonly tribe: number;
  readonly seat: () => number | null;
  readonly tribeOf: (player: number) => number;
  readonly unlockStatus: (
    kind: UnlockKind,
    typeId: number,
    tribe: number,
    player: number,
  ) => Promise<UnlockStatus>;
  readonly snapshot: () => WorldSnapshot;
  readonly goodIcon: GoodIconPainter;
}

/** Knowledge as a running game feeds it. The reference and its view load on the first open. */
export function createKnowledgeSource(deps: KnowledgeSourceDeps): KnowledgeSource {
  const { content } = deps;
  const settlement = createKnowledgeSettlement({
    content,
    tribe: deps.tribe,
    seat: deps.seat,
    tribeOf: deps.tribeOf,
    unlockStatus: deps.unlockStatus,
    progressOf: (player, tribe) => discoveryProgressOf(content, deps.snapshot(), player, tribe),
  });
  return {
    createView: async (thumbs) => {
      const [{ createKnowledgeBase }, { createKnowledgeView }, { createKnowledgeArt }, { loadIr }] =
        await Promise.all([
          import('../../hud/knowledge/base.js'),
          import('../../hud/dom/knowledge/view.js'),
          import('@open-northland/world-view/knowledge/art'),
          import('@open-northland/content/ir/load'),
        ]);
      const [help, ir] = await Promise.all([loadObjectHelp(currentLocale()), loadIr()]);
      return createKnowledgeView({
        base: createKnowledgeBase(content, help),
        art: createKnowledgeArt({ ir, goodIcon: deps.goodIcon, thumbs }),
        settlement,
      });
    },
    refresh: settlement.refresh,
    buildingId: (typeId) => content.buildings.find((b) => b.typeId === typeId)?.id,
  };
}
