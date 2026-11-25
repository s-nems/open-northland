import { MISSION_BEHAVIOUR } from '@open-northland/data';
import { describe, expect, it } from 'vitest';
import { Owner, Settler, setMissionBehaviour } from '../../../src/components/index.js';
import type { Entity } from '../../../src/ecs/world.js';
import { Simulation } from '../../../src/index.js';
import { isInvulnerableHuman } from '../../../src/systems/conflict/invulnerable.js';
import { testContent } from '../../fixtures/content.js';

const SHIELDED = 1;
const OTHER = 2;
const VIKING_TRIBE = 1;
/** The fixture's aggressive animal tribe. */
const BEAR_TRIBE = 10;

function owned(sim: Simulation, player: number, tribe: number): Entity {
  const e = sim.world.create();
  sim.world.add(e, Settler, { tribe, jobType: null });
  sim.world.add(e, Owner, { player });
  return e;
}

describe('debug seat invulnerability', () => {
  it("shields a seat's humans, later ones too, and lifts again", () => {
    const sim = new Simulation({ seed: 1, content: testContent() });
    const before = owned(sim, SHIELDED, VIKING_TRIBE);
    sim.enqueueSetup({ kind: 'debugSetInvulnerable', player: SHIELDED, enabled: true });
    sim.step();
    const later = owned(sim, SHIELDED, VIKING_TRIBE);
    const stranger = owned(sim, OTHER, VIKING_TRIBE);
    const beast = owned(sim, SHIELDED, BEAR_TRIBE);
    const shielded = (e: Entity): boolean => isInvulnerableHuman(sim.world, sim.content, e);

    expect([before, later, stranger, beast].map(shielded)).toEqual([true, true, false, false]);

    sim.enqueueSetup({ kind: 'debugSetInvulnerable', player: SHIELDED, enabled: false });
    sim.step();
    expect(shielded(before)).toBe(false);
  });

  it("keeps a script's invulnerable bit whatever the seat", () => {
    const sim = new Simulation({ seed: 1, content: testContent() });
    const scripted = owned(sim, OTHER, VIKING_TRIBE);
    setMissionBehaviour(sim.world, scripted, MISSION_BEHAVIOUR.INVULNERABLE, true);
    expect(isInvulnerableHuman(sim.world, sim.content, scripted)).toBe(true);
  });
});
