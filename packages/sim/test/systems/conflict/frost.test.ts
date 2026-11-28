import { describe, expect, it } from 'vitest';
import {
  ActionPace,
  actionPacePct,
  addCurrentAtomic,
  addPerson,
  CurrentAtomic,
  FROST_AFTER_THAW,
  FROST_DRAG_PCT,
  FROST_FULL,
  FROST_THAW_PER_TICK,
  FROZEN_TICKS,
  Frost,
  frostAt,
  Health,
  isFrozen,
  Owner,
  PathFollow,
  Position,
} from '../../../src/components/index.js';
import type { Entity } from '../../../src/ecs/world.js';
import { cellAnchorNode, fx, Simulation } from '../../../src/index.js';
import { testContent } from '../../fixtures/content.js';
import { fixtureTick } from '../../fixtures/context.js';
import { grassCellMap } from '../../fixtures/terrain.js';

const VIKING = 1;
const WOODCUTTER = 1;
const HUMAN_PLAYER = 0;
const EAT_ATOMIC = 10;
const EAT_TICKS = 5;
const HALF_FROST = FROST_FULL / 2;
const FULL_PACE = 100;

function settlerAt(sim: Simulation, x: number, y: number): Entity {
  const e = sim.world.create();
  sim.world.add(e, Position, { x: fx.fromInt(x), y: fx.fromInt(y) });
  const sated = fx.fromInt(0);
  addPerson(sim.world, e, {
    tribe: VIKING,
    jobType: WOODCUTTER,
    hunger: sated,
    fatigue: sated,
    piety: sated,
    enjoyment: sated,
  });
  sim.world.add(e, Owner, { player: HUMAN_PLAYER });
  return e;
}

function chillBy(sim: Simulation, target: Entity, points: number): void {
  sim.enqueueSetup({ kind: 'debugChill', target, points });
  sim.step();
}

describe('frost', () => {
  it('melts while below full', () => {
    const sim = new Simulation({ seed: 1, content: testContent(), map: grassCellMap(12, 4) });
    const e = settlerAt(sim, 3, 1);
    chillBy(sim, e, HALF_FROST);
    const chilledAt = fixtureTick(sim);
    expect(frostAt(sim.world, e, chilledAt)).toBe(HALF_FROST);
    expect(isFrozen(sim.world, e)).toBe(false);
    for (let i = 0; i < 10; i++) sim.step();
    expect(frostAt(sim.world, e, chilledAt + 10)).toBe(HALF_FROST - 10 * FROST_THAW_PER_TICK);
    for (let i = 0; i < HALF_FROST / FROST_THAW_PER_TICK; i++) sim.step();
    expect(sim.world.has(e, Frost)).toBe(false);
  });

  it('slows a body by its frost, less as the frost melts', () => {
    const sim = new Simulation({ seed: 1, content: testContent(), map: grassCellMap(12, 4) });
    const e = settlerAt(sim, 3, 1);
    expect(actionPacePct(sim.world, e, 'walk')).toBe(FULL_PACE);
    chillBy(sim, e, HALF_FROST);
    const chilled = actionPacePct(sim.world, e, 'walk');
    expect(chilled).toBe(FULL_PACE - FROST_DRAG_PCT / 2);
    expect(actionPacePct(sim.world, e, 'attack')).toBe(chilled);
    sim.world.add(e, ActionPace, { walk: 2 * FULL_PACE });
    expect(actionPacePct(sim.world, e, 'walk')).toBe(2 * chilled);
    sim.world.remove(e, ActionPace);
    for (let i = 0; i < HALF_FROST / (2 * FROST_THAW_PER_TICK); i++) sim.step();
    const melting = actionPacePct(sim.world, e, 'walk');
    expect(melting).toBeGreaterThan(chilled);
    expect(melting).toBeLessThan(FULL_PACE);
  });

  it('freezes a body solid at full, holds it against orders, and lets it go thawing', () => {
    const sim = new Simulation({ seed: 1, content: testContent(), map: grassCellMap(12, 4) });
    const e = settlerAt(sim, 3, 1);
    addCurrentAtomic(sim.world, e, {
      atomicId: EAT_ATOMIC,
      duration: EAT_TICKS,
      effect: { kind: 'idle' },
      targetEntity: null,
      targetTile: null,
    });
    sim.step();
    sim.step();
    chillBy(sim, e, HALF_FROST);
    chillBy(sim, e, FROST_FULL);

    const frozen = sim.world.get(e, CurrentAtomic).effect;
    expect(frozen).toMatchObject({ kind: 'frozen', pose: { atomicId: EAT_ATOMIC, duration: EAT_TICKS } });
    const stood = { ...sim.world.get(e, Position) };

    const goal = cellAnchorNode(8, 1);
    sim.enqueueSetup({ kind: 'orderNeed', entity: e, need: 'hunger' });
    sim.enqueueSetup({ kind: 'moveUnit', entity: e, x: goal.hx, y: goal.hy });
    for (let i = 0; i < FROZEN_TICKS - 2; i++) sim.step();
    expect(isFrozen(sim.world, e)).toBe(true);
    expect(sim.world.get(e, Position)).toEqual(stood);

    for (let i = 0; i < 3; i++) sim.step();
    expect(isFrozen(sim.world, e)).toBe(false);
    const frost = frostAt(sim.world, e, fixtureTick(sim));
    expect(frost).toBeGreaterThan(FROST_AFTER_THAW - 3 * FROST_THAW_PER_TICK);
    expect(frost).toBeLessThanOrEqual(FROST_AFTER_THAW);
    for (let i = 0; i < 30; i++) sim.step();
    expect(sim.world.get(e, Position)).not.toEqual(stood);
  });

  it('holds a march in the ice and walks it on after the thaw', () => {
    const sim = new Simulation({ seed: 1, content: testContent(), map: grassCellMap(12, 4) });
    const e = settlerAt(sim, 3, 1);
    const goal = cellAnchorNode(8, 1);
    sim.enqueueSetup({ kind: 'moveUnit', entity: e, x: goal.hx, y: goal.hy });
    for (let i = 0; i < 14; i++) sim.step();
    chillBy(sim, e, FROST_FULL);
    const stood = { ...sim.world.get(e, Position) };
    for (let i = 0; i < FROZEN_TICKS - 2; i++) sim.step();
    expect(sim.world.get(e, Position)).toEqual(stood);
    expect(sim.world.has(e, PathFollow)).toBe(true);

    for (let i = 0; i < 400; i++) sim.step();
    expect(sim.world.has(e, PathFollow)).toBe(false);
    expect(sim.world.get(e, Position).x).toBeGreaterThan(stood.x + fx.fromInt(2));
  });

  it('marks the death of a frozen body', () => {
    const sim = new Simulation({ seed: 1, content: testContent(), map: grassCellMap(12, 4) });
    const e = settlerAt(sim, 3, 1);
    sim.world.add(e, Health, { hitpoints: 10, max: 10 });
    chillBy(sim, e, FROST_FULL);
    sim.enqueueSetup({ kind: 'debugKill', target: e });
    const deaths: unknown[] = [];
    for (let i = 0; i < 3; i++) {
      sim.step();
      deaths.push(...sim.events.current().filter((event) => event.kind === 'settlerDied'));
    }
    expect(deaths).toMatchObject([{ kind: 'settlerDied', entity: e, frozen: true }]);
  });
});
