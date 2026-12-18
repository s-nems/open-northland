import { describe, expect, it } from 'vitest';
import {
  Building,
  Health,
  JobAssignment,
  setDiplomacyStance,
  UNOWNED_KEY,
  writeEquipSlot,
} from '../../../src/components/index.js';
import { ZERO } from '../../../src/core/fixed.js';
import type { Entity } from '../../../src/ecs/world.js';
import { playerCombat, playerDeathLog, type Simulation } from '../../../src/index.js';
import { resolveCombatHit } from '../../../src/systems/settlers/atomics/effects/combat/hit/resolution.js';
import { placing } from '../../fixtures/buildings.js';
import { armedContent, armSoldier, SOLDIER_AXE_GOOD } from '../../fixtures/content/armed.js';
import { ctxOf } from '../../fixtures/context.js';
import {
  goalSim,
  HEADQUARTERS,
  kill,
  POINT,
  roundTrip,
  SOLDIER,
  spawn,
  stamped,
  VIKING,
  WOODCUTTER,
} from '../missions/support.js';

const VICTIM_SEAT = 2;
const STRIKER_SEAT = 3;
const WORKER = 1;
const GUARD = 2;
const STRIKER = 3;
const BYSTANDER = 4;
/** The fixture's leather armor good. */
const LEATHER = 1;
const LETHAL = { damage: 100_000 };

interface Battle {
  readonly sim: Simulation;
  readonly headquarters: Entity;
}

/** A woodcutter posted at his seat's headquarters and an armed guard of the same seat, both struck dead by
 *  another seat's man, and a bystander drained by no blow. */
function battle(): Battle {
  const sim = goalSim({ opcode: 'True' }, armedContent());
  sim.enqueueSetup({
    kind: 'placeBuilding',
    ...placing(sim.content, HEADQUARTERS, VIKING),
    x: POINT.hx,
    y: POINT.hy,
    owner: VICTIM_SEAT,
  });
  const near = (dx: number) => ({ hx: POINT.hx + dx, hy: POINT.hy });
  spawn(sim, {
    player: VICTIM_SEAT,
    missionId: WORKER,
    at: near(2),
    workplace: { x: POINT.hx, y: POINT.hy },
  });
  spawn(sim, { player: VICTIM_SEAT, missionId: GUARD, job: SOLDIER, at: near(3) });
  spawn(sim, { player: STRIKER_SEAT, missionId: STRIKER, at: near(4) });
  spawn(sim, { player: VICTIM_SEAT, missionId: BYSTANDER, at: near(5) });
  sim.run(2);
  const worker = stamped(sim, WORKER);
  const guard = stamped(sim, GUARD);
  armSoldier(sim.world, guard);
  writeEquipSlot(sim.world, guard, 'armor', 0, { goodType: LEATHER, degreeOfUse: ZERO });
  const headquarters = sim.world.get(worker, JobAssignment).workplace;
  expect(sim.world.get(headquarters, Building).buildingType).toBe(HEADQUARTERS);
  for (const victim of [worker, guard]) {
    resolveCombatHit(sim.world, ctxOf(sim), stamped(sim, STRIKER), victim, LETHAL, [], 'melee');
  }
  kill(sim, stamped(sim, BYSTANDER));
  return { sim, headquarters };
}

describe('casualty statistics', () => {
  let built: Battle | undefined;
  const fought = (): Battle => {
    built ??= battle();
    return built;
  };

  it('logs a struck worker with his workplace, the cause and the striker`s seat', () => {
    const { sim, headquarters } = fought();
    const [worker, guard, bystander] = playerDeathLog(sim.world, VICTIM_SEAT);

    expect(worker).toMatchObject({
      jobType: WOODCUTTER,
      kind: 'civilian',
      workplace: headquarters,
      workplaceType: HEADQUARTERS,
      cause: 'combat',
      killer: STRIKER_SEAT,
    });
    expect(guard).toMatchObject({ kind: 'soldier', weaponGood: SOLDIER_AXE_GOOD, armorGood: LEATHER });
    expect(bystander?.cause).toBe('other');
    expect(bystander?.killer).toBeUndefined();
    expect(playerCombat(sim.world, VICTIM_SEAT).deaths).toMatchObject({ combat: 2, other: 1 });
  });

  it('credits a kill to the striker by the victim`s seat and kit, a civilian never as a soldier', () => {
    const { sim } = fought();
    const striker = playerCombat(sim.world, STRIKER_SEAT);

    expect(striker.enemySoldiersKilled).toEqual([
      { weaponGood: SOLDIER_AXE_GOOD, armorGood: LEATHER, killed: 1 },
    ]);
    expect([...(striker.kills.get(VICTIM_SEAT)?.civilian.values() ?? [])]).toEqual([1]);
    expect(playerCombat(sim.world, VICTIM_SEAT).lossesByKiller).toEqual(new Map([[STRIKER_SEAT, 2]]));
  });

  it('credits no later death to a striker whose fatal blow the target survived', () => {
    const sim = goalSim({ opcode: 'True' }, armedContent());
    spawn(sim, { player: VICTIM_SEAT, missionId: WORKER, at: POINT });
    spawn(sim, { player: STRIKER_SEAT, missionId: STRIKER, at: { hx: POINT.hx + 1, hy: POINT.hy } });
    sim.run(2);
    const victim = stamped(sim, WORKER);
    resolveCombatHit(sim.world, ctxOf(sim), stamped(sim, STRIKER), victim, LETHAL, [], 'melee');
    // Healed before the cleanup reaps him: a draught, say.
    sim.world.mut(victim, Health).hitpoints = 1;
    sim.step();
    kill(sim, victim);

    const [death, ...more] = playerDeathLog(sim.world, VICTIM_SEAT);
    expect(more).toEqual([]);
    expect(death?.cause).toBe('other');
    expect(death?.killer).toBeUndefined();
    expect(playerCombat(sim.world, STRIKER_SEAT).kills.size).toBe(0);
  });

  it('scores a stray kill of an ally or a kill of no player as no enemy soldier killed', () => {
    const sim = goalSim({ opcode: 'True' }, armedContent());
    const near = (dx: number) => ({ hx: POINT.hx + dx, hy: POINT.hy });
    spawn(sim, { player: STRIKER_SEAT, missionId: STRIKER, at: POINT });
    spawn(sim, { player: VICTIM_SEAT, missionId: GUARD, job: SOLDIER, at: near(1) });
    spawn(sim, { missionId: BYSTANDER, job: SOLDIER, at: near(2) });
    sim.run(2);
    setDiplomacyStance(sim.world, STRIKER_SEAT, VICTIM_SEAT, 'friend');
    setDiplomacyStance(sim.world, VICTIM_SEAT, STRIKER_SEAT, 'friend');
    // A siege burst's stray blow, which leaves the alliance standing.
    for (const victim of [stamped(sim, GUARD), stamped(sim, BYSTANDER)]) {
      resolveCombatHit(sim.world, ctxOf(sim), stamped(sim, STRIKER), victim, LETHAL, [], 'collateral');
    }
    sim.step();
    const striker = playerCombat(sim.world, STRIKER_SEAT);

    expect([...(striker.friendlyKills.get(VICTIM_SEAT)?.soldier.values() ?? [])]).toEqual([1]);
    expect([...(striker.kills.get(UNOWNED_KEY)?.soldier.values() ?? [])]).toEqual([1]);
    expect(striker.kills.has(VICTIM_SEAT)).toBe(false);
    expect(striker.enemySoldiersKilled).toEqual([]);
  });

  it('keeps the log and the war through a save', () => {
    const { sim } = fought();
    const restored = roundTrip(sim);

    expect(playerDeathLog(restored.world, VICTIM_SEAT)).toEqual(playerDeathLog(sim.world, VICTIM_SEAT));
    expect(playerCombat(restored.world, STRIKER_SEAT)).toEqual(playerCombat(sim.world, STRIKER_SEAT));
  });
});
