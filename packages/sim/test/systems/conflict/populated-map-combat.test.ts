import { describe, expect, it } from 'vitest';
import { addPerson, CurrentAtomic, Health, Position, Settler } from '../../../src/components/index.js';
import type { Entity } from '../../../src/ecs/world.js';
import { fx, halfCellMapFromCells, Simulation, type TerrainMap } from '../../../src/index.js';
import { testContent } from '../../fixtures/content.js';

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

describe('a wild herd placed by command beside a viking', () => {
  it('fights a mutual fight: a bear charges him and he strikes back', () => {
    const content = testContent();
    const map = grass(9, 1);
    const sim = new Simulation({ seed: 1, content, map });
    // The herd leader stands on node (0,0); the pack members at hx=+1 and, clamped to the grid edge, on node 0.
    sim.enqueueSetup({ kind: 'spawnAnimalHerd', tribe: BEAR, x: 0, y: 0 });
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
    // test_axe against the bear's armour class 0.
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
