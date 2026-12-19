import type { EquipCategory } from '@open-northland/data';
import { describe, expect, it } from 'vitest';
import { Equipment, ensureEquipment, Health, writeEquipSlot } from '../../../../src/components/index.js';
import { ZERO } from '../../../../src/core/fixed.js';
import type { Entity } from '../../../../src/ecs/world.js';
import type { Simulation } from '../../../../src/index.js';
import { type MissionGoalOp, missionObjects } from '../../../../src/systems/missions/index.js';
import { goalMission, holds, POINT, runLoadPass, scriptedSim, spawn } from '../support.js';

const GROUP = 21;
/** Fixture goods: chain armour, mead, and wood, which no slot takes. */
const MAIL = 18;
const MEAD = 13;
const WOOD = 1;
/** A misc place past the first, so the goal reads every place. */
const LAST_MISC_PLACE = 1;
/** One tick places the setup units. */
const PLACED = 1;

const carry = (good: number, every = false): MissionGoalOp => ({
  opcode: 'HumansCarryEquipment',
  humanId: GROUP,
  good,
  ...(every ? { every: true } : {}),
});

/** A world judging `goal` over `size` members of the group, each without equipment until given some. */
function members(goal: MissionGoalOp, size: number): { sim: Simulation; people: Entity[] } {
  const sim = scriptedSim([goalMission(goal)]);
  for (let at = 0; at < size; at++)
    spawn(sim, { player: 0, missionId: GROUP, at: { hx: POINT.hx + 2 * at, hy: POINT.hy } });
  sim.run(PLACED);
  const people = [...missionObjects(sim.world, GROUP)];
  for (const e of people) if (sim.world.has(e, Equipment)) sim.world.remove(e, Equipment);
  return { sim, people };
}

function give(sim: Simulation, e: Entity, category: EquipCategory, good: number, place = 0): void {
  ensureEquipment(sim.world, e);
  writeEquipSlot(sim.world, e, category, place, { goodType: good, degreeOfUse: ZERO });
}

function judged(sim: Simulation): boolean {
  runLoadPass(sim);
  return holds(sim);
}

describe('peopleCarryEquipment', () => {
  it('holds for some member as soon as one carries the good, for every member once all do', () => {
    for (const every of [false, true]) {
      const one = members(carry(MAIL, every), 2);
      const [first, second] = one.people;
      if (first === undefined || second === undefined) throw new Error('unplaced');
      give(one.sim, first, 'armor', MAIL);
      // The other wears equipment, only not this good.
      give(one.sim, second, 'misc', MEAD);
      expect([every, judged(one.sim)]).toEqual([every, !every]);

      const all = members(carry(MAIL, every), 2);
      for (const e of all.people) give(all.sim, e, 'armor', MAIL);
      expect([every, judged(all.sim)]).toEqual([every, true]);
    }
  });

  it('finds a carried good in any misc place, and nobody carries a good no slot takes', () => {
    const misc = members(carry(MEAD), 1);
    const [person] = misc.people;
    if (person === undefined) throw new Error('unplaced');
    give(misc.sim, person, 'misc', MEAD, LAST_MISC_PLACE);
    expect(judged(misc.sim)).toBe(true);

    const wood = members(carry(WOOD), 1);
    expect(judged(wood.sim)).toBe(false);
  });

  it('does not hold for an empty group, nor for a member without equipment', () => {
    for (const every of [false, true]) {
      expect([every, judged(members(carry(MAIL, every), 0).sim)]).toEqual([every, false]);
      expect([every, judged(members(carry(MAIL, every), 1).sim)]).toEqual([every, false]);
    }
  });

  it('leaves the dead and the removed out of the group', () => {
    // The only carrier is dead: nobody living carries the good.
    const deadCarrier = members(carry(MAIL), 2);
    const [carrier] = deadCarrier.people;
    if (carrier === undefined) throw new Error('unplaced');
    give(deadCarrier.sim, carrier, 'armor', MAIL);
    deadCarrier.sim.world.mut(carrier, Health).hitpoints = 0;
    expect(judged(deadCarrier.sim)).toBe(false);

    // The one without it is dead, or already reaped: every living member carries it either way.
    for (const reaped of [false, true]) {
      const deadBare = members(carry(MAIL, true), 2);
      const [armed, bare] = deadBare.people;
      if (armed === undefined || bare === undefined) throw new Error('unplaced');
      give(deadBare.sim, armed, 'armor', MAIL);
      deadBare.sim.world.mut(bare, Health).hitpoints = 0;
      if (reaped) deadBare.sim.step();
      expect(missionObjects(deadBare.sim.world, GROUP)).toHaveLength(reaped ? 1 : 2);
      expect([reaped, judged(deadBare.sim)]).toEqual([reaped, true]);
    }

    // Every member of a wholly dead group lacks nothing, yet no living member carries anything.
    const allDead = members(carry(MAIL, true), 1);
    const [lone] = allDead.people;
    if (lone === undefined) throw new Error('unplaced');
    give(allDead.sim, lone, 'armor', MAIL);
    allDead.sim.world.mut(lone, Health).hitpoints = 0;
    expect(judged(allDead.sim)).toBe(false);
  });
});
