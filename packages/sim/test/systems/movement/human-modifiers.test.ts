import { ArmorType, JobType, TribeType, WeaponType } from '@open-northland/data';
import { describe, expect, it } from 'vitest';
import {
  Age,
  Armor,
  Equipment,
  Obstructed,
  PathFollow,
  PathRoute,
  Position,
  WalkFacing,
} from '../../../src/components/index.js';
import { exportSaveGame, fx, restoreSimulation, Simulation } from '../../../src/index.js';
import { updateObstruction } from '../../../src/systems/movement/collision/separation/obstruction.js';
import { nextWalkDirection } from '../../../src/systems/movement/turning.js';
import { walkStepModifiersOf } from '../../../src/systems/movement/walk-cost.js';
import { testContent } from '../../fixtures/content.js';
import { settlerAt } from '../../fixtures/settler.js';
import { followerAt, grassMap, pos, routeAt, ticksToArrive } from './system/support.js';

describe('human walk modifiers', () => {
  const content = {
    ...testContent(),
    jobs: [
      JobType.parse({ typeId: 103, id: 'soldier_spear_wooden', baseJob: 31 }),
      JobType.parse({ typeId: 104, id: 'hero_bjarni', plays: { profession: 104, hero: 3 } }),
    ],
    tribes: [
      TribeType.parse({ typeId: 201, id: 'tribe_a', kind: 'civilization' }),
      TribeType.parse({ typeId: 202, id: 'tribe_b', kind: 'civilization' }),
    ],
    weapons: [
      WeaponType.parse({ typeId: 1, id: 'light', tribeType: 201, jobType: 103, goodType: 501, weight: 1 }),
      WeaponType.parse({ typeId: 2, id: 'heavy', tribeType: 201, goodType: 504, weight: 4 }),
      WeaponType.parse({ typeId: 2, id: 'other_tribe', tribeType: 202, goodType: 502, weight: 8 }),
    ],
    armor: [ArmorType.parse({ typeId: 1, id: 'chain', goodType: 503, weight: 3 })],
  };

  it("reads the walk's age class off the settler's stage", () => {
    const sim = new Simulation({ seed: 1, content });
    const modifiers = (stage?: 'baby' | 'child') => {
      const e = settlerAt(sim, { tribe: 201, jobType: 103 });
      if (stage !== undefined) sim.world.add(e, Age, { ticks: 0, asOf: null, stage });
      return walkStepModifiersOf(sim.world, e, content, sim.tick);
    };
    expect(modifiers('baby')).toMatchObject({ age: 'baby' });
    expect(modifiers('child')).toMatchObject({ age: 'child' });
    expect(modifiers()).toMatchObject({ age: 'adult', equipmentWeight: 1 });
  });

  it('resolves combined worn weight, tribe-scoped weapons, class fallbacks and hero exemption', () => {
    const sim = new Simulation({ seed: 1, content });
    const e = settlerAt(sim, { tribe: 201, jobType: 103 });
    const weight = (of: typeof e) => walkStepModifiersOf(sim.world, of, content, sim.tick).equipmentWeight;
    const holding = (of: typeof e, weapon: number) =>
      sim.world.add(of, Equipment, {
        weapon: { goodType: weapon, degreeOfUse: fx.fromInt(1) },
        armor: null,
        boots: null,
        tool: null,
        misc: [null, null, null, null],
      });
    sim.world.add(e, Armor, { armorClass: 1 });
    expect(weight(e)).toBe(4); // bare-handed, his class's row; the stamped armor tier
    holding(e, 501);
    sim.world.mut(e, Equipment).armor = { goodType: 503, degreeOfUse: fx.fromInt(1) };
    expect(weight(e)).toBe(4); // his class's own good; permanent armor still counts at full use
    sim.world.mut(e, Equipment).weapon = { goodType: 504, degreeOfUse: fx.fromInt(0) };
    expect(weight(e)).toBe(7); // another good weighs as its own row
    sim.world.mut(e, Equipment).weapon = { goodType: 999, degreeOfUse: fx.fromInt(0) };
    expect(weight(e)).toBe(3); // unresolved worn good does not resurrect a class default
    const other = settlerAt(sim, { tribe: 202, jobType: 103 });
    holding(other, 502);
    expect(weight(other)).toBe(8);
    const hero = settlerAt(sim, { tribe: 201, jobType: 104 });
    holding(hero, 504);
    sim.world.add(hero, Armor, { armorClass: 1 });
    expect(weight(hero)).toBe(0);
  });
});

describe('human turning', () => {
  it('keeps a very slow heavy walk out of obstruction but still detects a real blockage', () => {
    const sim = new Simulation({ seed: 1, content: testContent(), map: grassMap(4, 2) });
    const e = followerAt(sim, 0, 0, [
      { x: 0, y: 0 },
      { x: 0.5, y: 0 },
    ]);
    const terrain = sim.terrain;
    if (terrain === undefined) throw new Error('mapped sim expected');
    const POST_IN_REACH = true;
    const NOT_GHOST = false;
    const HEAVY_LEG_COST = 200;
    const grindPass = (): void => {
      const legCost = sim.world.tryGet(e, PathFollow)?.legCost ?? 0;
      updateObstruction(sim.world, terrain, e, legCost, NOT_GHOST, POST_IN_REACH);
    };
    sim.world.mut(e, PathFollow).legCost = HEAVY_LEG_COST;
    for (let i = 0; i < 12; i++) {
      sim.world.mut(e, Position).x = fx.fromFloat(i / 400);
      grindPass();
    }
    expect(sim.world.has(e, PathFollow)).toBe(true);
    expect(sim.world.get(e, Obstructed).reroutes).toBe(0);
    sim.world.mut(e, WalkFacing).target = 3;
    for (let i = 0; i < 5; i++) grindPass();
    expect(sim.world.has(e, PathFollow)).toBe(true); // holding for a turn is not an obstruction
    sim.world.mut(e, WalkFacing).direction = 3;
    for (let i = 0; i < 4; i++) grindPass();
    expect(sim.world.has(e, PathFollow)).toBe(false);
    expect(sim.world.get(e, Obstructed).reroutes).toBe(1);
  });
  it.each([false, true])(
    'does not turn diagonally after a nudge (single-stop recovery: %s)',
    (singleStop) => {
      const sim = new Simulation({ seed: 1, content: testContent(), map: grassMap(4, 2) });
      const e = followerAt(sim, 0, 0, [
        { x: 0, y: 0 },
        { x: 0.5, y: 0 },
      ]);
      sim.world.mut(e, Position).y = fx.fromFloat(0.001);
      if (singleStop) {
        const route = sim.world.get(e, PathRoute);
        sim.world.add(e, PathRoute, { width: route.width, nodes: route.nodes.slice(1) });
        sim.world.mut(e, PathFollow).index = 0;
      }
      sim.step();
      expect(sim.world.get(e, WalkFacing)).toEqual({ direction: 0, target: 0 });
    },
  );
  it('uses eight sectors, shortest turns and the original opposite-heading ties', () => {
    expect(nextWalkDirection(0, 3)).toBe(1); // E → W via south
    expect(nextWalkDirection(3, 0)).toBe(2); // W → E via south
    expect(nextWalkDirection(6, 7)).toBe(5); // N → S via east
    expect(nextWalkDirection(7, 6)).toBe(1); // S → N via east
    expect(nextWalkDirection(0, 5)).toBe(5); // wrap around, shortest way
    expect(nextWalkDirection(5, 0)).toBe(0);
    expect(nextWalkDirection(1, 4)).toBe(7); // includes straight south
    expect(nextWalkDirection(4, 1)).toBe(3);
  });

  it('faces the new heading before advancing, holds intermediate turn ticks and retains facing', () => {
    const sim = new Simulation({ seed: 1, content: testContent(), map: grassMap(4, 2) });
    const e = followerAt(sim, 0, 0, [
      { x: 0, y: 0 },
      { x: 0.5, y: 0 },
    ]);
    sim.world.remove(e, WalkFacing); // original initial orientation is SW, not the pace fixture's E
    sim.step();
    expect(pos(sim, e).x).toBe(0);
    expect(sim.world.get(e, WalkFacing)).toEqual({ direction: 7, target: 0 });
    sim.step();
    expect(sim.world.get(e, WalkFacing).direction).toBe(1);
    expect(sim.world.get(e, PathFollow).legElapsed).toBe(0);
    sim.step();
    expect(sim.world.get(e, WalkFacing).direction).toBe(0);
    expect(pos(sim, e).x).toBe(0.0625);
    sim.step();
    expect(sim.world.get(e, WalkFacing).direction).toBe(0);
    expect(pos(sim, e).x).toBe(0.125);
    expect(ticksToArrive(sim, e)).toBe(6); // 8 move ticks + 2 held turn ticks total
    expect(sim.world.get(e, WalkFacing)).toEqual({ direction: 0, target: 0 });
    sim.world.add(
      e,
      PathRoute,
      routeAt(sim, [
        { x: 0.5, y: 0 },
        { x: 0, y: 0 },
      ]),
    );
    sim.world.add(e, PathFollow, { index: 1, legElapsed: 0, legCost: 0 });
    expect(ticksToArrive(sim, e)).toBe(11); // four-sector reversal adds three ticks
  });

  it('restores an in-progress turn and reaches the same final state', () => {
    const content = testContent();
    const map = grassMap(4, 2);
    const sim = new Simulation({ seed: 1, content, map });
    const e = followerAt(sim, 1, 0, [
      { x: 1, y: 0 },
      { x: 0.5, y: 0 },
    ]);
    sim.run(2);
    expect(sim.world.get(e, WalkFacing)).toEqual({ direction: 7, target: 3 });
    const restored = restoreSimulation(exportSaveGame(sim, { mapId: 'turn-test' }), { content, map });
    sim.run(9);
    restored.run(9);
    expect(restored.hashState()).toBe(sim.hashState());
    expect(restored.world.has(e, PathFollow)).toBe(false);
  });
});
