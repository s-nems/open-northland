import { describe, expect, it } from 'vitest';
import { Building, Owner } from '../../../../src/components/index.js';
import { ZERO } from '../../../../src/core/fixed.js';
import { type Entity, World } from '../../../../src/ecs/world.js';
import { ownedBuildings } from '../../../../src/systems/ai-shared/seat-roster.js';
import { standingHouse } from '../../../fixtures/buildings.js';
import { testContent } from '../../../fixtures/content.js';
import { HQ_TYPE, SEAT, VIKING } from '../support.js';

/** The memoized seat rosters: what invalidates them, and the ownership of the list they hand out. */

const RIVAL = 3;
/** The content the rosters' houses resolve in. */
const content = testContent();

function addBuilding(world: World, owner: number): Entity {
  const e = world.create();
  world.add(e, Building, { ...standingHouse(content, HQ_TYPE, VIKING), built: ZERO, level: 0 });
  world.add(e, Owner, { player: owner });
  return e;
}

describe('the seat rosters', () => {
  it('ascends by id even when the component stores hold the seat out of that order', () => {
    const world = new World();
    const lower = addBuilding(world, SEAT);
    const higher = addBuilding(world, SEAT);
    // Re-adding appends to both stores, so raw query order now trails the lower id behind the higher.
    world.remove(lower, Building);
    world.remove(lower, Owner);
    world.add(lower, Building, { ...standingHouse(content, HQ_TYPE, VIKING), built: ZERO, level: 0 });
    world.add(lower, Owner, { player: SEAT });
    expect([...world.query(Building, Owner)]).toEqual([higher, lower]);
    expect(ownedBuildings(world, SEAT)).toEqual([lower, higher]);
  });

  it('sees a new building, a destroyed one, and a capture stamped through World.add', () => {
    const world = new World();
    const kept = addBuilding(world, SEAT);
    expect(ownedBuildings(world, SEAT)).toEqual([kept]);

    const raised = addBuilding(world, SEAT);
    expect(ownedBuildings(world, SEAT)).toEqual([kept, raised]);

    world.add(raised, Owner, { player: RIVAL });
    expect(ownedBuildings(world, SEAT)).toEqual([kept]);
    expect(ownedBuildings(world, RIVAL)).toEqual([raised]);

    world.destroy(kept);
    expect(ownedBuildings(world, SEAT)).toEqual([]);
  });
});
