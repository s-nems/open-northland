import { describe, expect, it } from 'vitest';
import {
  CurrentAtomic,
  diplomacyStance,
  Engagement,
  FOG_MODE,
  Health,
  setDiplomacyStance,
} from '../../../src/components/index.js';
import { Simulation } from '../../../src/index.js';
import { provokeHostility } from '../../../src/systems/settlers/atomics/effects/combat/hit/reactions.js';
import { testContent } from '../../fixtures/content.js';
import { fighterAt, grassMap, P0, P1, VIKING, WOODCUTTER } from './engagement/support.js';
import { ctxOf } from './stances/support.js';

/**
 * The diplomacy table on the owner axis of `mayTarget`: two player-owned combatants engage only when
 * the attacker's directed stance toward the target's player is `enemy`, and a pair no command ever set
 * defaults to `enemy` - the everyone-hostile behavior worlds without diplomacy keep.
 */

const TICKS = 60;

function skirmishSim(): Simulation {
  return new Simulation({ seed: 1, content: testContent(), map: grassMap(5, 1) });
}

describe('diplomacyStance - the DiplomacyRules read/write pair', () => {
  it('stores a directed stance: setting from->to leaves to->from at its default', () => {
    const sim = skirmishSim();
    setDiplomacyStance(sim.world, P0, P1, 'friend');
    expect(diplomacyStance(sim.world, P0, P1)).toBe('friend');
    expect(diplomacyStance(sim.world, P1, P0)).toBe('enemy');
  });

  it('a landed blow under fog records the victim-to-attacker contact, even unseen', () => {
    const sim = new Simulation({ seed: 1, content: testContent(), map: grassMap(20, 1) });
    sim.enqueueSetup({ kind: 'setFogMode', mode: FOG_MODE.RECON_FOG_OF_WAR });
    // 15 cells = 1020 px apart: beyond both 408 px civilian eyes, so only the blow reveals anything.
    const attacker = fighterAt(sim, 0, 0, VIKING, WOODCUTTER, { owner: P0 });
    const victim = fighterAt(sim, 15, 0, VIKING, WOODCUTTER, { owner: P1 });
    sim.step(); // apply the mode and settle the first rebuild

    provokeHostility(sim.world, ctxOf(sim), attacker, victim);

    expect(sim.hasMetPlayer(P1, P0)).toBe(true); // the victim learned who struck it
    expect(sim.hasMetPlayer(P0, P1)).toBe(false); // the attacker learned nothing new
  });
});

describe('diplomacy in combat targeting (owner axis, full step() schedule)', () => {
  it('two owned players with no diplomacy set engage each other - the default stays hostile', () => {
    const sim = skirmishSim();
    const a = fighterAt(sim, 0, 0, VIKING, WOODCUTTER, { owner: P0 });
    const b = fighterAt(sim, 1, 0, VIKING, WOODCUTTER, { owner: P1 });

    sim.step();

    expect(sim.world.has(a, Engagement)).toBe(true);
    expect(sim.world.has(b, Engagement)).toBe(true);
  });

  it('mutual friends never auto-engage: no engagement and no damage over a long run', () => {
    const sim = skirmishSim();
    const a = fighterAt(sim, 0, 0, VIKING, WOODCUTTER, { owner: P0 });
    const b = fighterAt(sim, 1, 0, VIKING, WOODCUTTER, { owner: P1 });
    sim.enqueueSetup({ kind: 'setDiplomacy', from: P0, to: P1, state: 'friend' });
    sim.enqueueSetup({ kind: 'setDiplomacy', from: P1, to: P0, state: 'friend' });

    for (let i = 0; i < TICKS; i++) sim.step();

    expect(sim.world.has(a, Engagement)).toBe(false);
    expect(sim.world.has(b, Engagement)).toBe(false);
    expect(sim.world.get(a, Health).hitpoints).toBe(sim.world.get(a, Health).max);
    expect(sim.world.get(b, Health).hitpoints).toBe(sim.world.get(b, Health).max);
  });

  it('a neutral stance does not auto-engage either (approximation: treated like friend here)', () => {
    const sim = skirmishSim();
    const a = fighterAt(sim, 0, 0, VIKING, WOODCUTTER, { owner: P0 });
    const b = fighterAt(sim, 1, 0, VIKING, WOODCUTTER, { owner: P1 });
    sim.enqueueSetup({ kind: 'setDiplomacy', from: P0, to: P1, state: 'neutral' });
    sim.enqueueSetup({ kind: 'setDiplomacy', from: P1, to: P0, state: 'neutral' });

    for (let i = 0; i < TICKS; i++) sim.step();

    expect(sim.world.has(a, Engagement)).toBe(false);
    expect(sim.world.has(b, Engagement)).toBe(false);
  });

  it('a struck player turns on a one-way aggressor: the friend stance flips to enemy and retaliates', () => {
    const sim = skirmishSim();
    const aggressor = fighterAt(sim, 0, 0, VIKING, WOODCUTTER, { owner: P0, hitpoints: 1_000_000 });
    const pacified = fighterAt(sim, 1, 0, VIKING, WOODCUTTER, { owner: P1, hitpoints: 1_000_000 });
    sim.enqueueSetup({ kind: 'setDiplomacy', from: P0, to: P1, state: 'enemy' });
    sim.enqueueSetup({ kind: 'setDiplomacy', from: P1, to: P0, state: 'friend' });

    // Both blows are read as they land: a fed settler heals between them, so neither pool is still down
    // at the end of the run.
    let lowestAggressor = sim.world.get(aggressor, Health).hitpoints;
    let lowestPacified = sim.world.get(pacified, Health).hitpoints;
    for (let i = 0; i < TICKS; i++) {
      sim.step();
      lowestAggressor = Math.min(lowestAggressor, sim.world.get(aggressor, Health).hitpoints);
      lowestPacified = Math.min(lowestPacified, sim.world.get(pacified, Health).hitpoints);
    }

    // The first landed blow flipped the victim's stance, so the war became mutual.
    expect(diplomacyStance(sim.world, P1, P0)).toBe('enemy');
    expect(lowestPacified).toBeLessThan(sim.world.get(pacified, Health).max); // the enemy stance struck first
    expect(lowestAggressor).toBeLessThan(sim.world.get(aggressor, Health).max); // and the struck side hit back
  });

  it('a swing already under way when both sides make peace lands nothing and leaves the peace standing', () => {
    const sim = skirmishSim();
    const a = fighterAt(sim, 0, 0, VIKING, WOODCUTTER, { owner: P0, hitpoints: 1_000_000 });
    const b = fighterAt(sim, 1, 0, VIKING, WOODCUTTER, { owner: P1, hitpoints: 1_000_000 });
    const swings = () => [a, b].some((e) => sim.world.tryGet(e, CurrentAtomic)?.effect.kind === 'attack');
    for (let i = 0; i < TICKS && !swings(); i++) sim.step();
    expect(swings()).toBe(true);
    setDiplomacyStance(sim.world, P0, P1, 'friend');
    setDiplomacyStance(sim.world, P1, P0, 'friend');
    const struck: number[] = [];

    for (let i = 0; i < TICKS; i++) {
      sim.step();
      for (const event of sim.events.current()) if (event.kind === 'combatHit') struck.push(event.target);
    }

    expect(struck).toEqual([]);
    expect(diplomacyStance(sim.world, P0, P1)).toBe('friend');
    expect(diplomacyStance(sim.world, P1, P0)).toBe('friend');
  });

  it('an explicit attack order on a friend is skipped like any other invalid target', () => {
    const sim = skirmishSim();
    const a = fighterAt(sim, 0, 0, VIKING, WOODCUTTER, { owner: P0 });
    const friend = fighterAt(sim, 1, 0, VIKING, WOODCUTTER, { owner: P1 });
    sim.enqueueSetup({ kind: 'setDiplomacy', from: P0, to: P1, state: 'friend' });
    sim.enqueueSetup({ kind: 'setDiplomacy', from: P1, to: P0, state: 'friend' });
    sim.step(); // stances applied before the order below, so the order sees the friendship

    sim.enqueueSetup({ kind: 'attackUnit', entity: a, target: friend });
    for (let i = 0; i < TICKS; i++) sim.step();

    expect(sim.world.has(a, Engagement)).toBe(false);
    expect(sim.world.get(friend, Health).hitpoints).toBe(sim.world.get(friend, Health).max);
  });
});
