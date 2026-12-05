import { type ContentSet, parseContentSet } from '@open-northland/data';
import { ensureEquipment, writeEquipSlot } from '../../../src/components/index.js';
import { ZERO } from '../../../src/core/fixed.js';
import type { Entity, World } from '../../../src/ecs/world.js';
import { combatContent } from './combat.js';
import { economyContent } from './economy.js';
import { TEST_MANIFEST } from './index.js';
import { withLooks } from './looks.js';
import { societyContent } from './societies.js';

/** The soldier's profession in the fixture (`soldier_unarmed`). */
const SOLDIER = 31;
/** The armed class {@link armedContent} adds: a soldier holding {@link SOLDIER_AXE_GOOD} is played as it. */
export const AXE_SOLDIER = 32;
/** The weapon good that plays a soldier as {@link AXE_SOLDIER}. */
export const SOLDIER_AXE_GOOD = 19;
/** The class's weapon row, `test_axe`'s numbers: band [1, 2], 50 against an unarmoured target. */
export const SOLDIER_AXE_WEAPON = 13;

/** {@link testContent} with a soldier class armed by a good of its own, so a test arms a soldier the way
 *  the game does: by the weapon good he holds. */
export function armedContent(): ContentSet {
  return parseContentSet(
    withLooks({
      manifest: TEST_MANIFEST,
      ...economyContent,
      ...combatContent,
      ...societyContent,
      goods: [
        ...economyContent.goods,
        { typeId: SOLDIER_AXE_GOOD, id: 'soldier_axe', weight: 1, equip: { category: 'weapon' } },
      ],
      jobs: [
        ...economyContent.jobs,
        { typeId: AXE_SOLDIER, id: 'soldier_axe', plays: { profession: SOLDIER, armed: true } },
      ],
      weapons: [
        ...combatContent.weapons,
        {
          typeId: SOLDIER_AXE_WEAPON,
          id: 'test_soldier_axe',
          tribeType: 1,
          jobType: AXE_SOLDIER,
          goodType: SOLDIER_AXE_GOOD,
          minRange: 1,
          maxRange: 2,
          damage: { '0': 50, '1': 60, '2': 50 },
          hitSounds: { '0': 82, '1': 83, '2': 82 },
        },
      ],
    }),
  );
}

/** Put {@link SOLDIER_AXE_GOOD} in `e`'s weapon slot, as a scene arms a soldier before the first tick. */
export function armSoldier(world: World, e: Entity): void {
  ensureEquipment(world, e);
  writeEquipSlot(world, e, 'weapon', 0, { goodType: SOLDIER_AXE_GOOD, degreeOfUse: ZERO });
}
