import { describe, expect, it } from 'vitest';
import {
  Armor,
  CurrentAtomic,
  Equipment,
  type EquipmentSlot,
  MISC_EQUIP_SLOTS,
} from '../../../../src/components/index.js';
import type { Entity } from '../../../../src/ecs/world.js';
import { fx, Simulation } from '../../../../src/index.js';
import { combatSystem } from '../../../../src/systems/index.js';
import { testContent } from '../../../fixtures/content.js';

import { BEAR, ctxOf, FRANK, fighterAt, grassMap, VIKING, WOODCUTTER } from './support.js';

/** Dress `e` in an Equipment component whose armor slot holds `goodType` (null = an empty slot). */
function wearArmor(sim: Simulation, e: Entity, goodType: number | null): void {
  sim.world.add(e, Equipment, {
    boots: null,
    tool: null,
    weapon: null,
    armor: goodType === null ? null : { goodType, degreeOfUse: fx.fromInt(0) },
    misc: new Array<EquipmentSlot | null>(MISC_EQUIP_SLOTS).fill(null),
  });
}

describe('combatSystem - armor material column (the target armor material join)', () => {
  it('a weapon that lists no column for the target material does 0 damage (no harm), never negative', () => {
    const sim = new Simulation({ seed: 1, content: testContent(), map: grassMap(5, 1) });
    // The bear's test_bearfist lists only `damage["0"]` 40. A leather-clad (material 1) target selects
    // the material-1 column, which bearfist doesn't list → 0 damage (no subtraction, never negative).
    const bear = fighterAt(sim, 0, 0, BEAR, null);
    const viking = fighterAt(sim, 1, 0, VIKING, WOODCUTTER);
    sim.world.add(viking, Armor, { armorClass: 1 });

    combatSystem(sim.world, ctxOf(sim));

    expect(sim.world.get(bear, CurrentAtomic).effect).toEqual({
      kind: 'attack',
      target: viking,
      damage: 0, // bearfist has no damage["1"] column
      maxRange: 2, // test_bearfist reach, carried for the hit-frame re-check
    });
  });
});

describe('combatSystem - worn-armor override (the Equipment.armor slot)', () => {
  // The fixture's leather armor record is `{ typeId: 1, goodType: 1 }`, so a worn armor GOOD 1 resolves
  // to material 1 (test_axe damage["1"] = 60) through `armorByGoodType`, the same column a stamped
  // `Armor{armorClass: 1}` selects, but joined from the player-equipped inventory axis.

  it('worn armor overrides a scene-stamped Armor tier', () => {
    const sim = new Simulation({ seed: 1, content: testContent(), map: grassMap(5, 1) });
    const attacker = fighterAt(sim, 0, 0, VIKING, WOODCUTTER);
    const enemy = fighterAt(sim, 1, 0, FRANK, WOODCUTTER);
    sim.world.add(enemy, Armor, { armorClass: 2 }); // alone this would select column 2 (damage 0)
    wearArmor(sim, enemy, 1); // the worn leather good wins → material 1

    combatSystem(sim.world, ctxOf(sim));

    expect(sim.world.get(attacker, CurrentAtomic).effect).toEqual({
      kind: 'attack',
      target: enemy,
      damage: 60, // the worn good's column, not the stamped tier's
      hitFrames: [4],
      hitSoundType: 83,
      maxRange: 2,
    });
  });

  it('an empty armor slot falls back to the stamped Armor tier', () => {
    const sim = new Simulation({ seed: 1, content: testContent(), map: grassMap(5, 1) });
    const attacker = fighterAt(sim, 0, 0, VIKING, WOODCUTTER);
    const enemy = fighterAt(sim, 1, 0, FRANK, WOODCUTTER);
    sim.world.add(enemy, Armor, { armorClass: 1 });
    wearArmor(sim, enemy, null); // Equipment present, armor slot empty, not an override

    combatSystem(sim.world, ctxOf(sim));

    expect(sim.world.get(attacker, CurrentAtomic).effect).toEqual({
      kind: 'attack',
      target: enemy,
      damage: 60, // the stamped tier still selects material 1
      hitFrames: [4],
      hitSoundType: 83,
      maxRange: 2,
    });
  });
});
