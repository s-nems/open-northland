import type { ContentSet } from '@open-northland/data';
import type { UiString } from '../../../../content/gui/gfx.js';
import type { ContentIr } from '../../../../content/ir/rows.js';
import { mapGroundTable } from '../../../../content/map/loader.js';
import { buildingLabelsFromContent } from '../../../../view/game-tool-panel.js';
import { chestRewardLabel } from '../../../../view/unit-controls/action-hint/chest-contents.js';
import type { DrawnLandscape } from '../../view/landscape.js';
import type { ObjectsContent } from './stage.js';

/** What the Obiekty stage reads of the content and of the map's drawn landscape. A chest's reward
 *  names a paper as the game would hand it out with papers allowed. */
export function objectsContent(
  ir: ContentIr,
  content: ContentSet,
  uiString: UiString,
  landscape: Pick<DrawnLandscape, 'sprite'>,
): ObjectsContent {
  let buildings: ReadonlyMap<number, string> | null = null;
  const naming = {
    content,
    uiString,
    buildingLabel: (typeId: number) => {
      buildings ??= buildingLabelsFromContent(content);
      return buildings.get(typeId);
    },
    papersBanned: () => false,
  };
  return {
    catalogue: { ir, content, uiString },
    grounds: mapGroundTable(ir),
    sprite: (name, level) => landscape.sprite(name, level),
    chestReward: (kind, contents) => chestRewardLabel(naming, kind, contents),
  };
}
