import { goodName } from '@open-northland/i18n';
import {
  type HalfCellNode,
  type MissionDefinition,
  type MissionScript,
  positionOfNode,
} from '@open-northland/sim';
import { jobDisplayName } from '@open-northland/world/game/names';
import { sandboxContent } from '@open-northland/world/game/sandbox/index';
import { describe, expect, it } from 'vitest';
import { chestContentsLabel } from '../../../../src/view/unit-controls/action-hint/chest-contents.js';

const CONTENT = sandboxContent();
/** The chest type holding simple food, a bulk row counted per chest kind. */
const FOOD_CHEST = 20;
/** The chest type a placement without a level authors, which the table does not name. */
const SCRIPTED_CHEST = 0;
/** The chest types handing out a place-any paper and the smithy workshop with its smith. */
const ANY_HOUSE_CHEST = 50;
const SMITHY_CHEST = 70;
const SMITH = CONTENT.jobs.find((job) => job.id === 'smith')?.typeId ?? -1;
const CHEST_NODE: HalfCellNode = { hx: 40, hy: 20 };

function chest(kind: 'wooden' | 'magical', contents: number, node = CHEST_NODE) {
  const p = positionOfNode(node.hx, node.hy);
  return { id: 1, components: { Chest: { kind, contents }, Position: { x: p.x, y: p.y } } };
}

function naming(missions: readonly MissionDefinition[] | undefined, papersBanned = false) {
  const script: MissionScript | undefined = missions === undefined ? undefined : { missions };
  return {
    content: CONTENT,
    uiString: (_table: string, _id: number, fallback: string) => fallback,
    buildingLabel: () => undefined,
    papersBanned: () => papersBanned,
    missions: script,
    seatName: () => undefined,
  };
}

describe('the chest contents label', () => {
  it("counts the goods by the chest's kind and names nothing for a type the table lacks", () => {
    const food = CONTENT.goods.find((good) => good.id === 'food_simple');
    expect(food).toBeDefined();
    const name = food === undefined ? '' : goodName(food);
    expect(chestContentsLabel(naming(undefined), chest('wooden', FOOD_CHEST))).toBe(`${name} ×30`);
    expect(chestContentsLabel(naming(undefined), chest('magical', FOOD_CHEST))).toBe(`${name} ×48`);
    expect(chestContentsLabel(naming(undefined), chest('wooden', SCRIPTED_CHEST))).toBeNull();
  });

  it('names no paper while the game bans papers, only a workshop chest’s settler', () => {
    expect(chestContentsLabel(naming(undefined), chest('magical', ANY_HOUSE_CHEST))).not.toBeNull();
    expect(chestContentsLabel(naming(undefined, true), chest('magical', ANY_HOUSE_CHEST))).toBeNull();
    expect(chestContentsLabel(naming(undefined, true), chest('wooden', SMITHY_CHEST))).toBe(
      jobDisplayName(CONTENT, SMITH),
    );
  });
});
