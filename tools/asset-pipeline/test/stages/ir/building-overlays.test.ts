import { BuildingType } from '@open-northland/data';
import { describe, expect, it } from 'vitest';
import { applyBuildingGraphicsOverlays } from '../../../src/stages/ir/building-overlays.js';

const HUT = 2;
const HALL = 3;
const BARN = 4;
const STONE = 3;

describe('applyBuildingGraphicsOverlays', () => {
  it("joins a type's cost and upgrade target, and leaves a type the table omits at its defaults", () => {
    const [hut, barn] = applyBuildingGraphicsOverlays(
      [
        BuildingType.parse({ typeId: HUT, id: 'hut', kind: 'home' }),
        BuildingType.parse({ typeId: BARN, id: 'barn', kind: 'storage' }),
      ],
      {
        constructionCosts: new Map([[HUT, [{ goodType: STONE, amount: 2 }]]]),
        upgradeTargets: new Map([[HUT, HALL]]),
      },
    );
    expect(hut).toMatchObject({ construction: [{ goodType: STONE, amount: 2 }], upgradeTarget: HALL });
    expect(barn).toMatchObject({ construction: [] });
    expect(barn?.upgradeTarget).toBeUndefined();
  });
});
