import { describe, expect, it } from 'vitest';
import { isGroundedWall } from '../../src/object-gfx/grounding.js';

describe('isGroundedWall', () => {
  it('sets a whole wall run into the ground, corners included, but not the bridge filed with it', () => {
    const iceRun = (editName: string) => ({
      editName,
      editGroups: ['xMissionCD_Dungeon', 'xMissionCD_ice wall'],
    });
    expect(isGroundedWall(iceRun('iceDungeon_wall_01'))).toBe(true);
    expect(isGroundedWall(iceRun('iceDungeon_outer_01'))).toBe(true);
    expect(isGroundedWall(iceRun('iceDungeon_inv_04'))).toBe(true);
    expect(isGroundedWall(iceRun('ice bridge'))).toBe(false);
  });
});
