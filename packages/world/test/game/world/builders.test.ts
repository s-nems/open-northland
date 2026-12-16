import { GRASS } from '@open-northland/content/catalog/buildings';
import { components } from '@open-northland/sim';
import { describe, expect, it } from 'vitest';
import { authoredMap, meadowMap, mixedGrid } from '../../../../content/test/support/world-maps.js';
import { runAuthoredMap, runBareMap, terrainSceneFor } from '../../../src/game/world/index.js';
import { AUTHORED_ENTITIES, AUTHORED_ROWS, UNKNOWN_HOUSE } from '../../support/authored-entities.js';

/**
 * The three worlds a playable entry can land on - the demo strip, a bare imported map, and a map's
 * authored entities - plus the terrain projection they share.
 */

describe('terrainSceneFor', () => {
  it('projects a loaded map, else the synthetic grass strip', () => {
    // Default (no map) = the reproducible 6×1 grass strip the shot PNG + golden depend on.
    const fallback = terrainSceneFor();
    expect(fallback.width).toBe(6);
    expect(fallback.height).toBe(1);
    expect(fallback.typeIds).toEqual(new Array(6).fill(GRASS));

    // A loaded map draws its own ground, shade and heights.
    const map = meadowMap(2, 1);
    expect(terrainSceneFor(map)).toEqual({
      width: 2,
      height: 1,
      ground: map.ground,
      transitions: map.transitions,
      elevation: map.elevation,
      brightness: map.brightness,
    });
  });
});

describe('runBareMap (imported map with no authored entities)', () => {
  it('builds a navigable sim over the real grid but places NO demo entities', () => {
    const { Position, Building, Settler } = components;
    // The `?map=` viewer's default for a plain imported map: the map's own trees/ore spawn separately
    // (spawnMapResources, in the entry), so the bare sim itself must carry NONE of the synthetic
    // HQ/joinery/gatherer/carrier demo cluster that used to land on every map's top-left.
    const sim = runBareMap(7, mixedGrid(4, 3));
    expect(sim.terrain?.nodeCount).toBe(12);
    expect([...sim.world.query(Position)]).toHaveLength(0);
    expect([...sim.world.query(Building)]).toHaveLength(0);
    expect([...sim.world.query(Settler)]).toHaveLength(0);
  });
});

describe('runAuthoredMap (map.cif StaticObjects to sim commands)', () => {
  it('places the resolved buildings + settlers at their authored nodes', () => {
    const { Position, Building, Settler } = components;
    // ticks=1: placeBuilding/spawnSettler commands apply on the first step.
    const sim = runAuthoredMap(7, 1, authoredMap(), AUTHORED_ENTITIES, AUTHORED_ROWS);
    expect(sim).not.toBeNull();
    if (sim === null) throw new Error('expected an authored sim');

    // Positions truncated to whole CELLS: node (8,4) is cell (4,2)'s row-2 line, node (3,5) sits at
    // fractional (1.25, 2.5) → cell (1,2) - the authored anchors, on the map, at half-cell precision.
    const cellsOf = (comp: typeof Building | typeof Settler): string[] =>
      [...sim.world.query(comp)]
        .map((e) => sim.world.get(e, Position))
        .map((p) => `${Math.trunc(p.x / 65536)},${Math.trunc(p.y / 65536)}`)
        .sort();
    expect(cellsOf(Building)).toEqual(['0,0', '4,2']);
    expect(cellsOf(Settler)).toEqual(['1,2']);

    // The authored addgoods stock landed on the RIGHT building: the goods-bearing barracks (typeId 30)
    // holds 15 wheat (good typeId 4); the other placement stays empty.
    const { Stockpile } = components;
    const stocked = [...sim.world.query(Building)]
      .map((e) => [sim.world.get(e, Building).buildingType, sim.world.get(e, Stockpile).amounts.get(4)])
      .sort((a, b) => (a[0] ?? 0) - (b[0] ?? 0));
    expect(stocked).toEqual([
      [30, 15],
      [31, undefined],
    ]);
  });

  it('leaves the placements of an absent seat off the map but keeps their content rows', () => {
    const { Building, Owner, Settler } = components;
    const full = runAuthoredMap(7, 1, authoredMap(), AUTHORED_ENTITIES, AUTHORED_ROWS);
    const sim = runAuthoredMap(7, 1, authoredMap(), AUTHORED_ENTITIES, AUTHORED_ROWS, {}, {}, [0]);
    if (sim === null || full === null) throw new Error('expected an authored sim');
    expect([...sim.world.query(Settler)]).toEqual([]);
    // Only the neutral barracks stands; the seat-0 one is gone.
    const buildings = [...sim.world.query(Building)];
    expect(buildings.map((e) => sim.world.get(e, Building).buildingType)).toEqual([31]);
    expect(buildings.some((e) => sim.world.tryGet(e, Owner)?.player === 0)).toBe(false);
    // A restore resolves content without the roster, so the catalog must not shrink.
    expect(sim.content.buildings.map((b) => b.typeId)).toEqual(full.content.buildings.map((b) => b.typeId));
  });

  it('returns null when nothing resolves (caller falls back to the demo slice)', () => {
    const unresolvable = {
      buildings: [{ ...UNKNOWN_HOUSE, player: 1, hx: 2, hy: 2 }],
      humans: [],
      animals: [],
    };
    expect(runAuthoredMap(7, 1, authoredMap(), unresolvable, AUTHORED_ROWS)).toBeNull();
  });
});
