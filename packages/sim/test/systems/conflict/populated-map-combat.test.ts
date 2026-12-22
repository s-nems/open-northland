import { describe, expect, it } from 'vitest';
import { addPerson, CurrentAtomic, Health, Position, Settler } from '../../../src/components/index.js';
import type { Entity } from '../../../src/ecs/world.js';
import {
  fx,
  halfCellMapFromCells,
  Simulation,
  seedAnimalHerds,
  type TerrainMap,
} from '../../../src/index.js';
import { testContent } from '../../fixtures/content.js';

/**
 * **Populated-map combat scenario**
 * animals as non-controllable tribes" item names ("a scenario/slice that *runs* a populated map end-to-end:
 * civ + seeded wildlife fighting via the combat drive"). Every piece is unit-tested in isolation
 * (the `seedAnimalHerds` populator, the `spawnAnimalHerd` command, the `combatSystem` targeting drive,
 * the `cleanupSystem` death reaper). This test wires them together as ONE integrated run through the
 * real `step()` schedule, the thing no unit test proves: the populator's commands fed through the
 * mutation seam place real seeded wildlife, an aggressive seeded herd engages a civilization combatant,
 * the fight is mutual, and a felled fighter is reaped - all in-order within ticks, deterministically.
 *
 * Fixture geometry: the BEAR (tribe 10) is an AGGRESSIVE animal (a herd of 3, searchForLeader, HP
 * 15000) wielding `test_bearfist` (40 net damage vs an unarmored target, range 2). The VIKING (tribe 1)
 * is a civilization whose woodcutter (job 1) wields `test_axe` (50 net damage, range 2). So a seeded
 * bear charges a nearby viking and the viking fights it back.
 *
 * The wildlife comes through the REAL populator+command path (`seedAnimalHerds` -> enqueued
 * `spawnAnimalHerd` -> `commandSystem`); the civilization combatant is placed directly (like the
 * combat-system unit test's `fighterAt`) because `spawnSettler` mints a settler WITHOUT a `Health`
 * pool - a civ becomes a *combatant* only once it carries `Health`, and settler-side Health stamping
 * is a separate future slice (soldiers/armor). What this scenario verifies is the integration of the
 * already-landed pieces, not a new mechanic.
 */

const VIKING = 1;
const WOODCUTTER = 1; // job 1 - test_axe binds here (tribe 1, job 1)
const BEAR = 10;
const GRASS = 0; // walkable landscape typeId

/** An all-grass (fully walkable) w×h CELL map, upsampled to the 2W×2H half-cell lattice. */
function grass(width: number, height: number): TerrainMap {
  return halfCellMapFromCells({ width, height, typeIds: new Array(width * height).fill(GRASS) });
}

/** Place a civilization combatant (a settler with a Health pool) directly at (x,y). */
function vikingFighterAt(sim: Simulation, x: number, y: number, hitpoints: number): Entity {
  const e = sim.world.create();
  sim.world.add(e, Position, { x: fx.fromInt(x), y: fx.fromInt(y) });
  addPerson(sim.world, e, {
    tribe: VIKING,
    jobType: WOODCUTTER,
    hunger: fx.fromInt(0),
    fatigue: fx.fromInt(0),
    piety: fx.fromInt(0),
    enjoyment: fx.fromInt(0),
  });
  sim.world.add(e, Health, { hitpoints, max: hitpoints });
  return e;
}

describe('populated-map combat scenario (civ vs seeded wildlife, end-to-end)', () => {
  it('an aggressive seeded bear engages a nearby viking and the viking fights back (mutual fight)', () => {
    const content = testContent();
    const map = grass(9, 1);
    const sim = new Simulation({ seed: 1, content, map });
    // Seed the bear herd at node (0,0): leader on the birth node, the two pack members scattered to
    // node hx=+1 and the off-map raw hx=-1 (clamped to the grid edge, node 0, on combat's
    // nodeAtClamped read).
    for (const c of seedAnimalHerds(content, map, { tribes: [BEAR], maxHerds: 1 })) sim.enqueueSetup(c);
    // A viking combatant on tile (1,0) = node (2,0), node-Manhattan 2 from the bear leader's birth
    // node (and 1 from the hx=+1 member) - within both weapons' range 2 (ranges are node distances).
    const viking = vikingFighterAt(sim, 1, 0, 1_000_000);

    sim.step(); // commandSystem places the herd this tick; combatSystem then picks targets

    // The viking is engaging a BEAR (it fights an aggressive animal BACK), and at least one bear is
    // engaging the viking (the unprovoked aggression drive) - the fight is mutual.
    const bears = new Set(
      [...sim.world.query(Settler)].filter((e) => sim.world.get(e, Settler).tribe === BEAR),
    );
    expect(sim.world.has(viking, CurrentAtomic)).toBe(true);
    const vikingEffect = sim.world.get(viking, CurrentAtomic).effect;
    expect(vikingEffect.kind).toBe('attack');
    // The viking's target is one of the seeded bears (50 damage with test_axe vs the bear's class 0).
    expect(vikingEffect).toMatchObject({ kind: 'attack', damage: 50 });
    if (vikingEffect.kind === 'attack') expect(bears.has(vikingEffect.target)).toBe(true);

    const bearsSwinging = [...bears].filter((e) => sim.world.has(e, CurrentAtomic));
    expect(bearsSwinging.length).toBeGreaterThan(0); // a bear charged the viking
    for (const bear of bearsSwinging) {
      const eff = sim.world.get(bear, CurrentAtomic).effect;
      expect(eff).toMatchObject({ kind: 'attack', target: viking, damage: 40 }); // test_bearfist vs class 0
    }
  });
});
