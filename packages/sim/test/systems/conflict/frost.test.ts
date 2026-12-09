import { MISSION_BEHAVIOUR } from '@open-northland/data';
import { describe, expect, it } from 'vitest';
import {
  ActionPace,
  actionPacePct,
  addCurrentAtomic,
  addPerson,
  CurrentAtomic,
  Equipment,
  FROST_AFTER_THAW,
  FROST_BLOW_PCT,
  FROST_DRAG_PCT,
  FROST_FULL,
  FROST_THAW_PER_TICK,
  FROZEN_TICKS,
  Frost,
  frostAt,
  frostDragPct,
  frostFromDamage,
  Health,
  isFrozen,
  Owner,
  PathFollow,
  Position,
  setMissionBehaviour,
  stampMissionId,
} from '../../../src/components/index.js';
import type { Entity } from '../../../src/ecs/world.js';
import { cellAnchorNode, fx, Simulation } from '../../../src/index.js';
import {
  applyPendingHitReactions,
  type PendingHitReaction,
} from '../../../src/systems/settlers/atomics/effects/combat/hit/reaction.js';
import { resolveCombatHit } from '../../../src/systems/settlers/atomics/effects/combat/hit/resolution.js';
import { testContent } from '../../fixtures/content.js';
import { ctxOf, fixtureTick } from '../../fixtures/context.js';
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

  it('slows a body on a concave curve, less as the frost melts', () => {
    const sim = new Simulation({ seed: 1, content: testContent(), map: grassCellMap(12, 4) });
    const e = settlerAt(sim, 3, 1);
    expect(actionPacePct(sim.world, e, 'walk')).toBe(FULL_PACE);
    expect(frostDragPct(200)).toBe(21);
    expect(frostDragPct(HALF_FROST)).toBe(45);
    expect(frostDragPct(FROST_FULL)).toBe(FROST_DRAG_PCT);
    chillBy(sim, e, HALF_FROST);
    const chilled = actionPacePct(sim.world, e, 'walk');
    expect(chilled).toBe(FULL_PACE - frostDragPct(HALF_FROST));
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

  it('applies frost from damaging melee blows via FROST_BLOWS trait or frost amulet without stacking', () => {
    const base = testContent();
    const FROST_AMULET = 999;
    const sampleGood = base.goods[0];
    if (sampleGood === undefined) throw new Error('expected at least one good in testContent');
    const content = {
      ...base,
      goods: [
        ...base.goods,
        {
          ...sampleGood,
          typeId: FROST_AMULET,
          id: 'amulet_frost',
          weight: 0,
          atomics: {},
          equip: { category: 'misc' as const, wears: false, frostOnHitPct: FROST_BLOW_PCT },
        },
      ],
    };
    const sim = new Simulation({ seed: 1, content, map: grassCellMap(12, 4) });
    const attacker = settlerAt(sim, 3, 1);
    const target = settlerAt(sim, 4, 1);
    sim.world.add(attacker, Health, { hitpoints: 100, max: 100 });
    sim.world.add(target, Health, { hitpoints: 100, max: 100 });
    sim.world.add(target, Owner, { player: 1 });

    // Without trait or amulet: no frost applied.
    const ctx = ctxOf(sim);
    const pending: PendingHitReaction[] = [];
    resolveCombatHit(sim.world, ctx, attacker, target, { damage: 20 }, pending, 'melee');
    applyPendingHitReactions(sim.world, ctx, pending);
    expect(frostAt(sim.world, target, ctx.tick)).toBe(0);

    // With two frost amulets: applies once (no stacking), proportional to target max HP.
    sim.world.add(attacker, Equipment, {
      tool: null,
      weapon: null,
      armor: null,
      boots: null,
      misc: [
        { goodType: FROST_AMULET, degreeOfUse: fx.fromInt(0) },
        { goodType: FROST_AMULET, degreeOfUse: fx.fromInt(0) },
      ],
    });
    pending.length = 0;
    const wound = resolveCombatHit(sim.world, ctx, attacker, target, { damage: 20 }, pending, 'melee');
    applyPendingHitReactions(sim.world, ctx, pending);
    expect(wound && 'damage' in wound ? wound.damage : 0).toBeGreaterThan(0);
    const dealt = wound && 'damage' in wound ? wound.damage : 0;
    expect(frostAt(sim.world, target, ctx.tick)).toBe(frostFromDamage(dealt, 100, FROST_BLOW_PCT));

    // With FROST_BLOWS trait on a blow that pushes frost to full: freezes and beats flinch/stun in the same batch.
    sim.world.remove(attacker, Equipment);
    setMissionBehaviour(sim.world, attacker, MISSION_BEHAVIOUR.FROST_BLOWS, true);
    pending.length = 0;
    pending.push({ kind: 'stun', victim: target });
    resolveCombatHit(sim.world, ctx, attacker, target, { damage: 50 }, pending, 'melee');
    applyPendingHitReactions(sim.world, ctx, pending);
    expect(isFrozen(sim.world, target)).toBe(true);

    // A victim killed by a later hit in the same tick is not frozen before cleanup reaps it.
    const dying = settlerAt(sim, 5, 1);
    sim.world.add(dying, Health, { hitpoints: 0, max: 100 });
    pending.length = 0;
    pending.push({ kind: 'chill', victim: dying, points: FROST_FULL });
    applyPendingHitReactions(sim.world, ctx, pending);
    expect(isFrozen(sim.world, dying)).toBe(false);
    expect(frostAt(sim.world, dying, ctx.tick)).toBe(0);
  });

  it('applies frost via ApplyEffectInArea and ApplyEffectToHumans mission results', () => {
    const areaPoint = cellAnchorNode(3, 1);
    const sim = new Simulation({
      seed: 1,
      content: testContent(),
      map: grassCellMap(12, 4),
      missions: {
        missions: [
          {
            successfullIf: 0,
            active: true,
            visible: false,
            goals: [],
            results: [
              {
                opcode: 'ApplyEffectInArea',
                player: HUMAN_PLAYER,
                point: areaPoint,
                range: 2,
                effect: 'frost',
                amountPct: 50,
              },
            ],
          },
          {
            successfullIf: 0,
            active: true,
            visible: false,
            goals: [],
            results: [
              {
                opcode: 'ApplyEffectToHumans',
                humanId: 7,
                effect: 'frost',
                amountPct: 100,
              },
            ],
          },
        ],
      },
    });
    const inArea = settlerAt(sim, 3, 1);
    const tagged = settlerAt(sim, 9, 1);
    sim.world.add(inArea, Health, { hitpoints: 100, max: 100 });
    sim.world.add(tagged, Health, { hitpoints: 100, max: 100 });
    stampMissionId(sim.world, tagged, 7);
    sim.enqueueSetup({ kind: 'setMissionsEnabled', enabled: true });
    sim.step();
    expect(frostAt(sim.world, inArea, fixtureTick(sim))).toBe(HALF_FROST);
    expect(isFrozen(sim.world, inArea)).toBe(false);
    expect(isFrozen(sim.world, tagged)).toBe(true);
  });
});
