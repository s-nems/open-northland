import { hexDistanceBetween } from '@open-northland/data';
import { describe, expect, it } from 'vitest';
import { CurrentAtomic, Engagement, MoveGoal, Position, Resource } from '../../../../src/components/index.js';
import { fx, Simulation } from '../../../../src/index.js';
import {
  anchorOnlyFootprint,
  combatSystem,
  stampResourceFootprintData,
} from '../../../../src/systems/index.js';
import { testContent } from '../../../fixtures/content.js';
import {
  ctxOf,
  FRANK,
  fighterAt,
  grassMap,
  HARVEST_ATOMIC,
  HUNTER,
  P0,
  P1,
  splitMap,
  VIKING,
  WOOD,
  WOODCUTTER,
} from './support.js';

describe('combat hostility - the owner (player) axis', () => {
  it('two OWNED units of the SAME player never fight (a player’s own army is friendly)', () => {
    const sim = new Simulation({ seed: 1, content: testContent(), map: grassMap(5, 1) });
    const a = fighterAt(sim, 0, 0, VIKING, WOODCUTTER, { owner: P0 });
    fighterAt(sim, 1, 0, VIKING, WOODCUTTER, { owner: P0 }); // same player, adjacent

    combatSystem(sim.world, ctxOf(sim));

    expect(sim.world.has(a, CurrentAtomic)).toBe(false);
  });

  it('an OWNED unit and an UNOWNED same-tribe unit are neutral (owned-vs-unowned same tribe)', () => {
    const sim = new Simulation({ seed: 1, content: testContent(), map: grassMap(5, 1) });
    const owned = fighterAt(sim, 0, 0, VIKING, WOODCUTTER, { owner: P0 });
    const neutral = fighterAt(sim, 1, 0, VIKING, WOODCUTTER); // no owner - belongs to nobody

    combatSystem(sim.world, ctxOf(sim));

    expect(sim.world.has(owned, CurrentAtomic)).toBe(false); // the owned unit leaves the neutral alone
    expect(sim.world.has(neutral, CurrentAtomic)).toBe(false); // and vice-versa
  });
});

describe('walk-into-melee - an OWNED combatant advances on a spotted enemy', () => {
  it('an UNOWNED combatant does NOT advance (swing-in-place only - unchanged behaviour)', () => {
    const sim = new Simulation({ seed: 1, content: testContent(), map: grassMap(10, 1) });
    const a = fighterAt(sim, 0, 0, VIKING, WOODCUTTER); // unowned
    fighterAt(sim, 5, 0, FRANK, WOODCUTTER); // unowned enemy, beyond reach

    combatSystem(sim.world, ctxOf(sim));

    expect(sim.world.has(a, CurrentAtomic)).toBe(false);
    expect(sim.world.has(a, Engagement)).toBe(false); // no advance drive for an unowned unit
    expect(sim.world.has(a, MoveGoal)).toBe(false);
  });

  it('releases an enemy it cannot reach and goes back to work', () => {
    // The stance twin of the attack-move case: an enemy well inside sight but across an unswimmable column,
    // so no cell an axe could strike it from is one this fighter can stand on.
    const sim = new Simulation({ seed: 1, content: testContent(), map: splitMap(14, 5, 6) });
    fighterAt(sim, 2, 2, VIKING, WOODCUTTER, { owner: P0 });
    fighterAt(sim, 9, 2, VIKING, WOODCUTTER, { owner: P1 }); // 14 nodes off, inside SIGHT_RADIUS_NODES
    const wood = sim.world.create(); // work waiting on its own bank
    sim.world.add(wood, Position, { x: fx.fromInt(3), y: fx.fromInt(2) });
    sim.world.add(wood, Resource, { goodType: WOOD, remaining: 100, harvestAtomic: HARVEST_ATOMIC });
    stampResourceFootprintData(sim.world, wood, anchorOnlyFootprint());

    sim.run(400); // the walk out, then the harvest's strokes with their cadence

    // Every idle moment between atomics re-acquires the enemy across the water: without the release the
    // chase re-benches the woodcutter each time and the tree is never touched.
    expect(sim.world.get(wood, Resource).remaining).toBeLessThan(100);
  });

  it('still shoots across the water it cannot walk across', () => {
    // Unreachability refuses the WALK, never the swing: a bow reaches over the column (4 nodes, inside its
    // [3, 17] band), so the archer's own cell is a firing cell and the far bank is still a target.
    const sim = new Simulation({ seed: 1, content: testContent(), map: splitMap(14, 5, 6) });
    const a = fighterAt(sim, 5, 2, VIKING, HUNTER, { owner: P0 });
    const enemy = fighterAt(sim, 7, 2, VIKING, WOODCUTTER, { owner: P1 });

    combatSystem(sim.world, ctxOf(sim));

    expect(sim.world.get(a, CurrentAtomic).effect).toMatchObject({ kind: 'attack', target: enemy });
  });

  it('falls through to a reachable enemy farther out instead of re-picking the near one across water', () => {
    // The near enemy's whole axe band lies on the far bank, so it is no candidate at all and the
    // nearest-first search reaches the one this fighter can close on.
    const sim = new Simulation({ seed: 1, content: testContent(), map: splitMap(14, 12, 6) });
    const a = fighterAt(sim, 5, 2, VIKING, WOODCUTTER, { owner: P0 }); // node (10, 4), hugging the water
    fighterAt(sim, 7, 2, VIKING, WOODCUTTER, { owner: P1 }); // node (14, 4) - 4 nodes off, over the column
    fighterAt(sim, 5, 5, VIKING, WOODCUTTER, { owner: P1 }); // node (11, 10) - 7 nodes off, same bank

    combatSystem(sim.world, ctxOf(sim));

    expect(sim.world.has(a, Engagement)).toBe(true);
    // It walks to a contact cell of the SAME-BANK enemy, inside the axe's 1..2 map points of its node.
    const goal = sim.terrain?.coordsOf(sim.world.get(a, MoveGoal).cell);
    if (goal === undefined) throw new Error('mapless sim');
    const reach = hexDistanceBetween(goal.x, goal.y, 11, 10);
    expect(reach).toBeGreaterThanOrEqual(1);
    expect(reach).toBeLessThanOrEqual(2);
  });
});
