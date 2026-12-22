import { describe, expect, it } from 'vitest';
import { ensureEquipment, Settler, writeEquipSlot } from '../../../../../src/components/index.js';
import type { Entity } from '../../../../../src/ecs/world.js';
import { fx, Simulation } from '../../../../../src/index.js';
import {
  isDesperate,
  unitDanger,
  type ZoneThreat,
} from '../../../../../src/systems/ai-shared/military/defence/index.js';
import { aiContent } from '../../../../fixtures/ai-content.js';
import { ctxOf } from '../../../../fixtures/context.js';
import { grassNodeMap } from '../../../../fixtures/terrain.js';

const VIKING = 1;
const FOE = 3;
const CIVILIST = 6;
const BARE_SOLDIER = 31;
const SPEARMAN = 32;
/** Any good in the armour slot is armour worn. */
const ARMOUR_GOOD = 1;
/** Where the enemies wait while the town is set up, out of every soldier's sight. */
const FAR_OFF = { x: 120, y: 90 };

function sim(): Simulation {
  return new Simulation({ seed: 1, content: aiContent(), map: grassNodeMap(128, 96) });
}

function spawn(s: Simulation, jobType: number, owner: number, at = FAR_OFF): Entity {
  const before = new Set(s.world.query(Settler));
  s.enqueueSetup({ kind: 'spawnSettler', jobType, x: at.x, y: at.y, tribe: VIKING, owner });
  s.step();
  const spawned = [...s.world.query(Settler)].find((e) => !before.has(e));
  if (spawned === undefined) throw new Error('setup: the spawn was refused');
  return spawned;
}

describe('computer defence - danger', () => {
  it("weighs a unit by the original's values: civilian 1, soldier 10, and 10 for armour and for a weapon", () => {
    const s = sim();
    const ctx = ctxOf(s);
    const armoured = spawn(s, SPEARMAN, FOE);
    ensureEquipment(s.world, armoured);
    writeEquipSlot(s.world, armoured, 'armor', 0, { goodType: ARMOUR_GOOD, degreeOfUse: fx.fromInt(0) });

    expect(unitDanger(s.world, ctx, spawn(s, CIVILIST, FOE))).toBe(1);
    expect(unitDanger(s.world, ctx, spawn(s, BARE_SOLDIER, FOE))).toBe(10);
    expect(unitDanger(s.world, ctx, spawn(s, SPEARMAN, FOE))).toBe(20);
    expect(unitDanger(s.world, ctx, armoured)).toBe(30);
  });

  it('calls a zone desperate only when its shelters are rung and its armed danger is twice its defence', () => {
    const zone = (armedDanger: number, defence: number, sheltersRung = true, unarmed = 0): ZoneThreat => ({
      anchor: 1 as Entity,
      x: 0,
      y: 0,
      radius: 0,
      intruders: [],
      danger: armedDanger + unarmed,
      armedDanger,
      defence,
      sheltersRung,
    });

    // Forces roughly a match leave the people at work.
    expect(isDesperate(zone(30, 20))).toBe(false);
    expect(isDesperate(zone(40, 20))).toBe(false);
    expect(isDesperate(zone(50, 20))).toBe(true);
    expect(isDesperate(zone(20, 0))).toBe(true);
    // The shelters are rung first.
    expect(isDesperate(zone(50, 20, false))).toBe(false);
    // Under the defend threshold nothing is desperate, defenceless or not.
    expect(isDesperate(zone(5, 0))).toBe(false);
    // Unarmed intruders alone never make a zone desperate, however heavily they weigh.
    expect(isDesperate(zone(0, 0, true, 30))).toBe(false);
  });
});
