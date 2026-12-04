import { describe, expect, it } from 'vitest';
import {
  CurrentAtomic,
  GroundDrop,
  LostWay,
  MoveGoal,
  Owner,
  PathRequest,
  PlayerOrder,
  Position,
  Resource,
} from '../../../src/components/index.js';
import { findPath, positionOfNode } from '../../../src/index.js';
import { createChest } from '../../../src/systems/chests/index.js';
import {
  canPlaceBuilding,
  canPlaceWorkFlag,
  contentFootprintCells,
  dynamicBlockOverlay,
  footprintCellsOf,
  plannerSystem,
  resourceBlockedCells,
  resourceFootprintForGood,
  resourceWorkCell,
  routeRegions,
  stampResourceFootprint,
  unstampResourceFootprint,
} from '../../../src/systems/index.js';
import { placing, typeHouse } from '../../fixtures/buildings.js';
import {
  CHEST_GFX,
  CLAY,
  CLAY_ATOMIC,
  CLAY_DIGGER,
  content,
  MUSHROOM,
  MUSHROOM_ATOMIC,
  STONE,
  STONE_ATOMIC,
  STONE_GFX,
  STONE_VARIANT_GFX,
  TEST_HUT,
  TREE_GFX,
  VIKING,
  WOOD,
  WOOD_ATOMIC,
} from './resource-footprint/content.js';
import {
  coords,
  ctxOf,
  grassMap,
  mappedSim,
  placeGroundDrop,
  placeResource,
  placeSettler,
  placeWoodcutter,
  terrainOf,
} from './resource-footprint/support.js';

function cellsForGood(goodType: number) {
  const set = content();
  const key = resourceFootprintForGood(set, goodType);
  return key === null ? null : contentFootprintCells(set, key);
}

describe('resource footprints', () => {
  it('derives walk/build/work cells from the harvest-stage LandscapeGfx full state', () => {
    const fp = cellsForGood(WOOD);

    expect(fp?.sourceGfxIndex).toBe(TREE_GFX);
    expect(fp?.walk).toEqual([{ dx: 0, dy: 0 }]);
    expect(fp?.build).toEqual([
      { dx: -1, dy: 0 },
      { dx: 0, dy: 0 },
      { dx: 1, dy: 0 },
    ]);
    expect(fp?.work).toEqual([
      { dx: -1, dy: 0 },
      { dx: 1, dy: 0 },
    ]);
  });

  it('expands LandscapeGfx area runs along +x when deriving resource footprints', () => {
    const fp = cellsForGood(STONE);

    expect(fp?.sourceGfxIndex).toBe(STONE_GFX);
    expect(fp?.walk).toEqual([
      { dx: -1, dy: 0 },
      { dx: 0, dy: 0 },
      { dx: 1, dy: 0 },
    ]);
  });

  it('can stamp the specific LandscapeGfx variant used by a placed resource', () => {
    const sim = mappedSim(grassMap(7, 3));
    const terrain = terrainOf(sim);
    const e = sim.world.create();
    sim.world.add(e, Position, positionOfNode(2, 1)); // anchored at node (2,1)
    sim.world.add(e, Resource, { goodType: STONE, remaining: 3, harvestAtomic: STONE_ATOMIC });

    expect(stampResourceFootprint(sim.world, sim.content, e, STONE, STONE_VARIANT_GFX)).toBe(true);

    expect(footprintCellsOf(sim.world, e).sourceGfxIndex).toBe(STONE_VARIANT_GFX);
    const blocked = resourceBlockedCells(sim.world, terrain);
    expect(blocked.has(terrain.nodeAt(4, 1))).toBe(true);
    expect(blocked.has(terrain.nodeAt(1, 1))).toBe(false);
  });

  it('walk-blocks stamped resource bodies and updates the overlay incrementally after add/remove', () => {
    const sim = mappedSim();
    const terrain = terrainOf(sim);
    const tree = placeResource(sim, WOOD, WOOD_ATOMIC, 3, 1);

    const blocked = resourceBlockedCells(sim.world, terrain);
    expect(blocked.has(terrain.nodeAt(3, 1))).toBe(true);
    expect(sim.world.verifyCaches()).toEqual([]);

    placeResource(sim, WOOD, WOOD_ATOMIC, 5, 1);
    expect(resourceBlockedCells(sim.world, terrain)).toBe(blocked);
    expect(blocked.has(terrain.nodeAt(5, 1))).toBe(true);
    expect(sim.world.verifyCaches()).toEqual([]);

    unstampResourceFootprint(sim.world, tree);
    sim.world.destroy(tree);
    expect(sim.world.verifyCaches()).toEqual([]);
    expect(resourceBlockedCells(sim.world, terrain)).toBe(blocked);
    expect(blocked.has(terrain.nodeAt(3, 1))).toBe(false);
    expect(blocked.has(terrain.nodeAt(5, 1))).toBe(true);
    expect(sim.world.verifyCaches()).toEqual([]);
  });

  it('feeds the dynamic pathfinding overlay so routes avoid standing trees', () => {
    const sim = mappedSim(grassMap(5, 3));
    const terrain = terrainOf(sim);
    placeResource(sim, WOOD, WOOD_ATOMIC, 2, 1);

    const path = findPath(
      terrain,
      terrain.nodeAt(0, 1),
      terrain.nodeAt(4, 1),
      dynamicBlockOverlay(sim.world, ctxOf(sim), terrain),
    );

    expect(path).not.toBeNull();
    expect(coords(terrain, path)).not.toContainEqual({ x: 2, y: 1 });
  });

  it('keeps non-blocking harvest patches traversable and workable on their anchor', () => {
    const sim = mappedSim(grassMap(5, 3));
    const terrain = terrainOf(sim);
    const mushroom = placeResource(sim, MUSHROOM, MUSHROOM_ATOMIC, 2, 1);

    const blocked = dynamicBlockOverlay(sim.world, ctxOf(sim), terrain);

    expect(blocked.has(terrain.nodeAt(2, 1))).toBe(false);
    expect(resourceWorkCell(sim.world, ctxOf(sim), terrain, mushroom, terrain.nodeAt(0, 1))).toBe(
      terrain.nodeAt(2, 1),
    );
  });

  it('keeps building bodies out of a resource build zone while allowing footprint-empty patches', () => {
    const sim = mappedSim();
    const terrain = terrainOf(sim);
    placeResource(sim, WOOD, WOOD_ATOMIC, 5, 2);

    expect(canPlaceBuilding(sim.world, ctxOf(sim), terrain, typeHouse(sim.content, TEST_HUT), 4, 2)).toBe(
      false,
    );
    expect(canPlaceBuilding(sim.world, ctxOf(sim), terrain, typeHouse(sim.content, TEST_HUT), 1, 2)).toBe(
      true,
    );

    const patchSim = mappedSim();
    placeResource(patchSim, MUSHROOM, MUSHROOM_ATOMIC, 4, 2);
    expect(
      canPlaceBuilding(
        patchSim.world,
        ctxOf(patchSim),
        terrainOf(patchSim),
        typeHouse(patchSim.content, TEST_HUT),
        4,
        2,
      ),
    ).toBe(true);
  });

  it('a chest blocks, reserves and is worked like a node, and frees its ground once opened', () => {
    const sim = mappedSim();
    const terrain = terrainOf(sim);
    const chest = createChest(sim.world, sim.content, { kind: 'wooden', contents: 20, x: 5, y: 2 });
    expect(footprintCellsOf(sim.world, chest).sourceGfxIndex).toBe(CHEST_GFX);
    expect(resourceBlockedCells(sim.world, terrain).has(terrain.nodeAt(5, 2))).toBe(true);
    // The build margin keeps a house off, and the work flag rule keeps a flag off the chest's own cell.
    expect(canPlaceBuilding(sim.world, ctxOf(sim), terrain, typeHouse(sim.content, TEST_HUT), 4, 2)).toBe(
      false,
    );
    expect(canPlaceWorkFlag(sim.world, ctxOf(sim), terrain, terrain.nodeAt(5, 2))).toBe(false);
    expect(canPlaceWorkFlag(sim.world, ctxOf(sim), terrain, terrain.nodeAt(4, 3))).toBe(true);
    // Worked from a cell of its record's work area, never from its own blocked node.
    const stance = terrain.coordsOf(resourceWorkCell(sim.world, ctxOf(sim), terrain, chest));
    expect(stance.y).toBe(3);
    expect([4, 5]).toContain(stance.x);

    unstampResourceFootprint(sim.world, chest);
    sim.world.destroy(chest);
    expect(canPlaceBuilding(sim.world, ctxOf(sim), terrain, typeHouse(sim.content, TEST_HUT), 4, 2)).toBe(
      true,
    );
    expect(canPlaceWorkFlag(sim.world, ctxOf(sim), terrain, terrain.nodeAt(5, 2))).toBe(true);
    expect(sim.world.verifyCaches()).toEqual([]);
  });

  it('targets the resource work cell in the planner instead of the blocked resource anchor', () => {
    const sim = mappedSim(grassMap(5, 3));
    const terrain = terrainOf(sim);
    const worker = placeWoodcutter(sim, 0, 1);
    const tree = placeResource(sim, WOOD, WOOD_ATOMIC, 2, 1);

    plannerSystem(sim.world, ctxOf(sim));

    expect(sim.world.has(worker, CurrentAtomic)).toBe(false);
    const stances = [terrain.nodeAt(1, 1), terrain.nodeAt(3, 1)]; // the work cells either side of the anchor
    const stance = sim.world.get(worker, MoveGoal).cell;
    expect(stances).toContain(stance);

    sim.world.remove(worker, MoveGoal);
    sim.world.remove(worker, PathRequest);
    Object.assign(sim.world.get(worker, Position), positionOfNode(terrain.coordsOf(stance).x, 1)); // standing on the work node
    plannerSystem(sim.world, ctxOf(sim));

    expect(sim.world.has(worker, MoveGoal)).toBe(false);
    expect(sim.world.get(worker, CurrentAtomic).targetEntity).toBe(tree);
  });

  it('skips a clay deposit buried under a building and heads for a reachable one instead', () => {
    // A house may legally land on a footprint-empty clay/mud deposit (its build zone is empty), burying it.
    // Its only work cell is its own walkable anchor, now walled in - a blocked goal findPath rejects. The pick
    // must skip it so the digger works a reachable deposit rather than stranding forever on the buried one.
    const sim = mappedSim(grassMap(10, 3));
    const terrain = terrainOf(sim);
    const digger = placeSettler(sim, CLAY_DIGGER, 0, 1);
    const buried = placeResource(sim, CLAY, CLAY_ATOMIC, 2, 1); // nearer, but about to be walled under a house
    placeResource(sim, CLAY, CLAY_ATOMIC, 6, 1); // farther, open ground
    sim.enqueueSetup({
      kind: 'placeBuilding',
      ...placing(sim.content, TEST_HUT, VIKING),
      x: 2,
      y: 1,
      force: true,
    });
    sim.step();
    expect(sim.world.isAlive(buried)).toBe(true); // a deposit is a resource, not decor - it survives under the house

    plannerSystem(sim.world, ctxOf(sim));

    // The digger walks to the reachable deposit's anchor (6,1), NOT the buried one's (2,1): the buried pick is
    // skipped, so it never latches onto the impossible route.
    expect(sim.world.get(digger, MoveGoal).cell).toBe(terrain.nodeAt(6, 1));
  });

  it('leaves a lone buried clay deposit un-mined without stranding the digger', () => {
    // With no reachable alternative the pick simply returns nothing - the digger never latches onto a route it
    // can't complete, and the buried deposit survives full (faithful: clay stays under the house). Without the
    // gate the digger would hold a MoveGoal to the buried anchor (2,1) every tick, forever.
    const sim = mappedSim(grassMap(6, 3));
    const terrain = terrainOf(sim);
    const digger = placeSettler(sim, CLAY_DIGGER, 0, 1);
    const buried = placeResource(sim, CLAY, CLAY_ATOMIC, 2, 1);
    sim.enqueueSetup({
      kind: 'placeBuilding',
      ...placing(sim.content, TEST_HUT, VIKING),
      x: 2,
      y: 1,
      force: true,
    });
    sim.step();

    sim.run(80);

    expect(sim.world.has(digger, CurrentAtomic)).toBe(false); // never harvests the buried deposit
    expect(sim.world.tryGet(digger, MoveGoal)?.cell).not.toBe(terrain.nodeAt(2, 1)); // not stranded on the buried anchor
    expect(sim.world.get(buried, Resource).remaining).toBe(3); // untouched under the house
  });

  it('sends a unit ORDERED onto a resource to the nearest reachable node instead of stalling it', () => {
    // The reported bug: accidentally right-clicking a tree left the unit standing still, because the
    // resource walk body makes its anchor an unreachable goal (findPath rejects an occupied goal).
    // moveUnit must snap such a goal to the nearest standable node so the unit walks to the tree's edge.
    const sim = mappedSim(grassMap(8, 5));
    const terrain = terrainOf(sim);
    const worker = placeWoodcutter(sim, 0, 2);
    sim.world.add(worker, Owner, { player: VIKING });
    placeResource(sim, WOOD, WOOD_ATOMIC, 4, 2); // walk cell = its own anchor node (4,2)
    const treeNode = terrain.nodeAt(4, 2);
    const startX = sim.world.get(worker, Position).x;

    sim.enqueueSetup({ kind: 'moveUnit', entity: worker, x: 4, y: 2 }); // right on the tree body
    sim.step();

    const goal = sim.world.get(worker, MoveGoal).cell;
    expect(goal).not.toBe(treeNode); // snapped off the blocked anchor
    expect(terrain.isWalkable(goal)).toBe(true);
    expect(dynamicBlockOverlay(sim.world, ctxOf(sim), terrain).has(goal)).toBe(false);
    expect(terrain.neighbours(treeNode)).toContain(goal); // the nearest node - a neighbour of the tree
    expect(sim.world.has(worker, PlayerOrder)).toBe(true); // the order took (was not refused)

    sim.run(30);
    expect(sim.world.get(worker, Position).x).toBeGreaterThan(startX); // walked toward the tree, not frozen
  });

  it('sends a unit ORDERED into a resource-sealed pocket to the pocket edge on its own side', () => {
    // Larger than the route-region pocket cap, so only the ringed node proves a pocket.
    const sim = mappedSim(grassMap(30, 20));
    const terrain = terrainOf(sim);
    const from = terrain.nodeAt(4, 20);
    const worker = placeWoodcutter(sim, 4, 20);
    sim.world.add(worker, Owner, { player: VIKING });
    const pocket = terrain.nodeAt(30, 20);
    for (let dy = -2; dy <= 2; dy++) {
      for (let dx = -2; dx <= 2; dx++) {
        const node = terrain.nodeAt(30 + dx, 20 + dy);
        if (node !== pocket && terrain.isWalkable(node))
          placeResource(sim, WOOD, WOOD_ATOMIC, 30 + dx, 20 + dy);
      }
    }
    expect(routeRegions(sim.world, ctxOf(sim), terrain).unroutable(from, pocket)).toBe(true);
    const startX = sim.world.get(worker, Position).x;

    sim.enqueueSetup({ kind: 'moveUnit', entity: worker, x: 30, y: 20 }); // the free node inside the ring
    sim.step();

    const goal = sim.world.get(worker, MoveGoal).cell;
    expect(routeRegions(sim.world, ctxOf(sim), terrain).unroutable(from, goal)).toBe(false);
    expect(Math.abs(terrain.xOf(goal) - 30)).toBeLessThanOrEqual(4); // at the ring, not somewhere far
    expect(Math.abs(terrain.yOf(goal) - 20)).toBeLessThanOrEqual(4);

    sim.run(60);
    expect(sim.world.has(worker, LostWay)).toBe(false);
    expect(sim.world.get(worker, Position).x).toBeGreaterThan(startX);
  });

  it('leaves an ordered goal on open ground exactly where the player clicked (no snap)', () => {
    const sim = mappedSim(grassMap(8, 5));
    const terrain = terrainOf(sim);
    const worker = placeWoodcutter(sim, 0, 2);
    sim.world.add(worker, Owner, { player: VIKING });

    sim.enqueueSetup({ kind: 'moveUnit', entity: worker, x: 5, y: 2 }); // open grass
    sim.step();

    expect(sim.world.get(worker, MoveGoal).cell).toBe(terrain.nodeAt(5, 2)); // untouched - fast path
  });

  it('collects a drop under a non-blocking deposit before starting another harvest', () => {
    const sim = mappedSim(grassMap(5, 3));
    // The digger stands ON the clay anchor - a walkable deposit that lists its own anchor as a work
    // cell is worked from the anchor (the original's clay digger squarely on the pit), so the work
    // cell resolves to the anchor even for a settler approaching from the side.
    const worker = placeSettler(sim, CLAY_DIGGER, 2, 1);
    const node = placeResource(sim, CLAY, CLAY_ATOMIC, 2, 1);
    const drop = placeGroundDrop(sim, CLAY, 1, 2, 1);

    expect(resourceWorkCell(sim.world, ctxOf(sim), terrainOf(sim), node, terrainOf(sim).nodeAt(1, 1))).toBe(
      terrainOf(sim).nodeAt(2, 1),
    );

    plannerSystem(sim.world, ctxOf(sim));

    const atomic = sim.world.get(worker, CurrentAtomic);
    expect(atomic.atomicId).toBe(22);
    expect(atomic.targetEntity).toBe(drop);
    expect(atomic.effect.kind).toBe('pickup');
  });

  it('routes a ground drop under a resource by the stocked pickup good even if its marker diverges', () => {
    const sim = mappedSim(grassMap(5, 3));
    const worker = placeSettler(sim, CLAY_DIGGER, 2, 1);
    const node = placeResource(sim, CLAY, CLAY_ATOMIC, 2, 1);
    const drop = placeGroundDrop(sim, CLAY, 1, 2, 1);
    sim.world.mut(drop, GroundDrop).goodType = STONE;

    expect(resourceWorkCell(sim.world, ctxOf(sim), terrainOf(sim), node, terrainOf(sim).nodeAt(1, 1))).toBe(
      terrainOf(sim).nodeAt(2, 1),
    );

    plannerSystem(sim.world, ctxOf(sim));

    const atomic = sim.world.get(worker, CurrentAtomic);
    expect(atomic.atomicId).toBe(22);
    expect(atomic.targetEntity).toBe(drop);
    expect(atomic.effect.kind).toBe('pickup');
  });
});
