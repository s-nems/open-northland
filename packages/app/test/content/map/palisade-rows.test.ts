import type { ContentIr } from '@open-northland/content/ir/rows';
import { wallCoverNames, wallPostNames } from '@open-northland/content/map/palisade-rows';
import { describe, expect, it } from 'vitest';

describe('wall post names', () => {
  it('name the wall graphics a player raises as a line, never a gate nor a wall no player owns', () => {
    const row = (typeId: number, id: string, playerIdAllowed: boolean) => ({
      typeId,
      id,
      maxValency: 100,
      playerIdAllowed,
      transitions: [[9, typeId, 2, 1, 0]],
    });
    const ir: ContentIr = {
      landscape: [row(82, 'wall', true), row(83, 'wall_gate_closed', true), row(85, 'wall', false)],
      landscapeGfx: [
        { index: 1, editName: 'wall_01', logicType: 82 },
        { index: 2, editName: 'wall_torpfosten', logicType: 82 },
        { index: 3, editName: 'gate_01', logicType: 83 },
        { index: 4, editName: 'ruin_wall', logicType: 85 },
      ],
    };
    expect([...wallPostNames(ir)]).toEqual(['wall_01', 'wall_torpfosten']);
  });
});

describe('wall cover names', () => {
  it('name what blocks no walking, which a wall stands over, never a solid thing nor a good’s pile', () => {
    const blocks = [[1, 0, 0, 1]] as const;
    const ir: ContentIr = {
      landscape: [
        { typeId: 1, id: 'void', allowedOnEverything: true },
        { typeId: 4, id: 'tree' },
        { typeId: 50, id: 'brick' },
      ],
      goods: [{ id: 'brick', typeId: 7, landscapeType: 50 }],
      landscapeGfx: [
        { index: 1, editName: 'grass 01', logicType: 1 },
        { index: 2, editName: 'beech 01', logicType: 4, walkBlockAreas: blocks },
        { index: 3, editName: 'bush 01 barren', logicType: 4 },
        { index: 4, editName: 'brick pile 01', logicType: 50 },
      ],
    };
    expect([...wallCoverNames(ir)]).toEqual(['grass 01', 'bush 01 barren']);
  });
});
