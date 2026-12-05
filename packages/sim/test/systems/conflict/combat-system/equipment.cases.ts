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
  // The fixture's test_axe lists `damage { "0": 50, "1": 60, "2": 50 }`; leather (armor class 1,
  // material 1). Armor selects the swing's damage COLUMN: a viking woodcutter swings 50 at an UNARMORED
  // target (material 0) and 60 at a leather-clad one (material 1); a column the weapon lists no value
  // for resolves to 0. The armor's blockingValue comes off later, when the blow lands.

  it('an unarmored target (no Armor) takes the material-0 damage (unchanged behavior)', () => {
    const sim = new Simulation({ seed: 1, content: testContent(), map: grassMap(5, 1) });
    const attacker = fighterAt(sim, 0, 0, VIKING, WOODCUTTER);
    const enemy = fighterAt(sim, 1, 0, FRANK, WOODCUTTER); // no Armor -> material 0

    combatSystem(sim.world, ctxOf(sim));

    expect(sim.world.get(attacker, CurrentAtomic).effect).toEqual({
      kind: 'attack',
      target: enemy,
      damage: 50, // test_axe damage["0"]
      hitFrames: [4], // the bound clip's attack event
      hitSoundType: 82, // test_axe hitSounds["0"], the same material column as the damage
      maxRange: 2, // the melee reach, carried for the hit-frame re-check
    });
  });

  it('an armored target selects the per-material damage column for the swing', () => {
    const sim = new Simulation({ seed: 1, content: testContent(), map: grassMap(5, 1) });
    const attacker = fighterAt(sim, 0, 0, VIKING, WOODCUTTER);
    const enemy = fighterAt(sim, 1, 0, FRANK, WOODCUTTER);
    sim.world.add(enemy, Armor, { armorClass: 1 }); // leather: selects damage["1"] = 60 (material 1)

    combatSystem(sim.world, ctxOf(sim));

    expect(sim.world.get(attacker, CurrentAtomic).effect).toEqual({
      kind: 'attack',
      target: enemy,
      damage: 60, // test_axe damage["1"], the material-1 column; blockingValue comes off at the hit
      hitFrames: [4],
      hitSoundType: 83, // test_axe hitSounds["1"]: leather rings differently from bare skin
      maxRange: 2, // the melee reach, carried for the hit-frame re-check
    });
  });

  it('a target wearing an out-of-table armor class selects that class’s column (no record → the class is its own material)', () => {
    const sim = new Simulation({ seed: 1, content: testContent(), map: grassMap(5, 1) });
    const attacker = fighterAt(sim, 0, 0, VIKING, WOODCUTTER);
    const enemy = fighterAt(sim, 1, 0, FRANK, WOODCUTTER);
    sim.world.add(enemy, Armor, { armorClass: 3 }); // no armor record → the class value (3) is its own column

    combatSystem(sim.world, ctxOf(sim));

    // test_axe lists no `damage["3"]`, so the column is 0 - the swing connects but does this material no
    // harm (a class with no `[armortype]` record selects its own column rather than crashing). It lists
    // no `hitSounds["3"]` either, so the blow lands silently.
    expect(sim.world.get(attacker, CurrentAtomic).effect).toEqual({
      kind: 'attack',
      target: enemy,
      damage: 0,
      hitFrames: [4],
      maxRange: 2, // test_axe reach, carried for the hit-frame re-check
    });
  });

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

  it('a worn armor good selects its record’s material column', () => {
    const sim = new Simulation({ seed: 1, content: testContent(), map: grassMap(5, 1) });
    const attacker = fighterAt(sim, 0, 0, VIKING, WOODCUTTER);
    const enemy = fighterAt(sim, 1, 0, FRANK, WOODCUTTER);
    wearArmor(sim, enemy, 1); // the leather record's goodType → material 1

    combatSystem(sim.world, ctxOf(sim));

    expect(sim.world.get(attacker, CurrentAtomic).effect).toEqual({
      kind: 'attack',
      target: enemy,
      damage: 60, // test_axe damage["1"], the worn good's material column
      hitFrames: [4],
      hitSoundType: 83,
      maxRange: 2,
    });
  });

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

  it('a worn good with no armor record presents the bare column (no fallback to the stamped tier)', () => {
    const sim = new Simulation({ seed: 1, content: testContent(), map: grassMap(5, 1) });
    const attacker = fighterAt(sim, 0, 0, VIKING, WOODCUTTER);
    const enemy = fighterAt(sim, 1, 0, FRANK, WOODCUTTER);
    sim.world.add(enemy, Armor, { armorClass: 1 }); // the tier a silent fallback would leak through
    wearArmor(sim, enemy, 999); // no [armortype] record claims good 999

    combatSystem(sim.world, ctxOf(sim));

    // Mirrors the worn-weapon rule: an unresolvable worn good presents material 0, never the stamped tier.
    expect(sim.world.get(attacker, CurrentAtomic).effect).toEqual({
      kind: 'attack',
      target: enemy,
      damage: 50, // test_axe damage["0"]
      hitFrames: [4],
      hitSoundType: 82,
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
