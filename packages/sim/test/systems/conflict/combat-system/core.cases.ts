import { describe, expect, it } from 'vitest';
import { CurrentAtomic } from '../../../../src/components/index.js';
import { Simulation } from '../../../../src/index.js';
import { combatSystem } from '../../../../src/systems/index.js';
import { testContent } from '../../../fixtures/content.js';

import { ATTACK_ATOMIC, ctxOf, FRANK, fighterAt, grassMap, VIKING, WOODCUTTER } from './support.js';

describe('combatSystem - target selection + issuing the attack atomic', () => {
  it('an idle combatant swings at the nearest enemy in range, with the resolved net damage', () => {
    const sim = new Simulation({ seed: 1, content: testContent(), map: grassMap(5, 1) });
    const attacker = fighterAt(sim, 0, 0, VIKING, WOODCUTTER);
    const enemy = fighterAt(sim, 1, 0, FRANK, WOODCUTTER); // 2 nodes away - at the axe's maxRange 2

    combatSystem(sim.world, ctxOf(sim));

    const atomic = sim.world.get(attacker, CurrentAtomic);
    expect(atomic.atomicId).toBe(ATTACK_ATOMIC);
    expect(atomic.duration).toBe(4); // resolved via viking setatomic 81 -> viking_attack length 4
    // damage["0"] and hitSounds["0"], unarmored; melee reach carried for the hit-frame re-check
    expect(atomic.effect).toEqual({
      kind: 'attack',
      target: enemy,
      damage: 50,
      hitFrames: [4], // the bound clip's attack event
      hitSoundType: 82,
      maxRange: 2,
    });
    expect(atomic.targetEntity).toBe(enemy);
  });
});

describe('combatSystem - end-to-end through the real schedule', () => {
  it('two enemies fight to a kill: attack drains HP, cleanup reaps the felled one', () => {
    const sim = new Simulation({ seed: 1, content: testContent(), map: grassMap(5, 1) });
    const viking = fighterAt(sim, 0, 0, VIKING, WOODCUTTER, 1000);
    // The frank has a low pool and no weapon (job 2) - it can't fight back, so the viking grinds it down.
    const frank = fighterAt(sim, 1, 0, FRANK, 2, 120);

    // 50 net damage per swing, 4-tick swing -> 120 HP falls after 3 landed hits (~12+ ticks). Run enough.
    // Events are cleared each tick, so accumulate any settlerDied across the fight (the kill fires in ONE tick).
    let deaths = 0;
    for (let i = 0; i < 60 && sim.world.isAlive(frank); i++) {
      sim.step();
      deaths += sim.snapshot().events.filter((ev) => ev.kind === 'settlerDied').length;
    }

    expect(sim.world.isAlive(frank)).toBe(false); // ground down and reaped
    expect(sim.world.isAlive(viking)).toBe(true); // unharmed (the frank never attacked)
    expect(deaths).toBe(1); // exactly one death announced for render/audio (the felled frank)
  });
});
