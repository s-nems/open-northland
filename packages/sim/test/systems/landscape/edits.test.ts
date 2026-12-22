import { NEUTRAL_TINT } from '@open-northland/data';
import { describe, expect, it } from 'vitest';
import { LandscapeResource, Resource, ResourceFootprint, Stockpile } from '../../../src/components/index.js';
import { landscapeEditState } from '../../../src/components/landscape.js';
import { exportSaveGame, parseSaveGame, restoreSimulation, Simulation } from '../../../src/index.js';
import { cellOfNode } from '../../../src/nav/halfcell.js';
import { dynamicBlockOverlay, placementProbe } from '../../../src/systems/footprint/index.js';
import { placementGridRebuilds } from '../../../src/systems/footprint/placement/blocker-grid.js';
import { createResourceNode } from '../../../src/systems/footprint/resources.js';
import {
  removeLandscapes,
  setBuildForbidden,
  setLandscape,
  setVertexColors,
} from '../../../src/systems/landscape/edits.js';
import { landscapeBlocks, landscapesWithin } from '../../../src/systems/landscape/view.js';
import { SUCCESSFUL_IF } from '../../../src/systems/missions/index.js';
import { aiContent } from '../../fixtures/ai-content.js';
import { typeHouse } from '../../fixtures/buildings.js';
import { ctxOf } from '../../fixtures/context.js';
import { HUT, houseContent, LOAD_PASS, missionSim } from '../missions/support.js';
import { fresh, map, POINT, terrainOf, WALL } from './support.js';

/** The 16x16 node fixture's cells per side. */
const CELLS = 8;
/** Tint colours a script writes. */
const DUSK = 0x675e57;
const DARK = 0x484848;

describe('script landscape state and blockers', () => {
  it('keeps a cell blocked while another placement still holds it and frees it with the last', () => {
    const sim = fresh();
    const terrain = terrainOf(sim);
    const ctx = ctxOf(sim);
    // The authored wall at POINT covers (8,8) and (9,8); a wall one point left covers (7,8) and (8,8).
    const shared = terrain.nodeAt(8, 8);
    // Built now, so the verifier at the end proves the grid replayed every change below.
    expect(placementProbe(sim.world, sim.content, terrain, typeHouse(sim.content, HUT)).canPlace(10, 8)).toBe(
      false,
    );
    expect(setLandscape(sim.world, ctx, { hx: 7, hy: 8 }, 1, 0)).toBe(true);
    const doubled = landscapeBlocks(sim.world, terrain);
    expect(doubled.walk.has(shared)).toBe(true);
    removeLandscapes(sim.world, ctxOf(sim), terrain, POINT, 0);
    const halved = landscapeBlocks(sim.world, terrain);
    expect(halved.walk.has(shared)).toBe(true);
    expect(halved.walk.has(terrain.nodeAt(9, 8))).toBe(false);
    removeLandscapes(sim.world, ctxOf(sim), terrain, { hx: 7, hy: 8 }, 0);
    const cleared = landscapeBlocks(sim.world, terrain);
    expect(cleared.walk.has(shared)).toBe(false);
    // Each edit mints a view naming only the cells whose blocking changed, chained from the one before.
    expect(doubled.next).toBe(halved);
    expect(halved.next).toBe(cleared);
    expect(halved.changes.filter((c) => c.channel === 'walk')).toEqual([
      { node: terrain.nodeAt(9, 8), channel: 'walk', entered: false },
    ]);
    expect(cleared.changes.filter((c) => c.channel === 'walk')).toEqual([
      { node: terrain.nodeAt(7, 8), channel: 'walk', entered: false },
      { node: shared, channel: 'walk', entered: false },
    ]);
    expect(dynamicBlockOverlay(sim.world, ctx, terrain).has(shared)).toBe(false);
    expect(placementProbe(sim.world, sim.content, terrain, typeHouse(sim.content, HUT)).canPlace(10, 8)).toBe(
      true,
    );
    expect(placementGridRebuilds(sim.world)).toBe(1);
    expect(sim.world.verifyCaches()).toEqual([]);
  });

  it('rejects a saved map restored against different landscape inputs', () => {
    const sim = fresh();
    const saved = exportSaveGame(sim);
    const changed = map();
    expect(() =>
      restoreSimulation(saved, {
        content: sim.content,
        map: { ...changed, landscapes: { types: [], placements: [] } },
      }),
    ).toThrow(/mapFingerprint/);
  });

  it('removes authored full-body collision and margins from cached navigation and placement', () => {
    const sim = fresh();
    const terrain = terrainOf(sim);
    const ctx = ctxOf(sim);
    const node = terrain.nodeAt(9, 8);
    expect(dynamicBlockOverlay(sim.world, ctx, terrain).has(node)).toBe(true);
    expect(placementProbe(sim.world, sim.content, terrain, typeHouse(sim.content, HUT)).canPlace(10, 8)).toBe(
      false,
    );
    removeLandscapes(sim.world, ctxOf(sim), terrain, POINT, 0);
    expect(dynamicBlockOverlay(sim.world, ctx, terrain).has(node)).toBe(false);
    expect(placementProbe(sim.world, sim.content, terrain, typeHouse(sim.content, HUT)).canPlace(10, 8)).toBe(
      true,
    );
    expect(sim.landscapeEdits().removed).toEqual([0]);
    expect(sim.world.verifyCaches()).toEqual([]);
  });

  it('replaces all objects at an anchor and filters removals by the catalog group', () => {
    const sim = fresh();
    const terrain = terrainOf(sim);
    removeLandscapes(sim.world, ctxOf(sim), terrain, POINT, 100, 'smoke');
    expect(sim.landscapeEdits().removed).toEqual([1]);
    expect(setLandscape(sim.world, ctxOf(sim), POINT, 2, 3)).toBe(true);
    expect(sim.landscapeEdits().removed).toEqual([0, 1]);
    expect(sim.landscapeEdits().added).toEqual([{ id: 2, typeId: 2, ...POINT, level: 3 }]);
    expect(setLandscape(sim.world, ctxOf(sim), POINT, 999, 0)).toBe(false);
    expect(sim.landscapeEdits().added).toHaveLength(1);
  });

  it("paints a tint as cells: the point's cell plus range/2 less one rings, clamped to the map", () => {
    const sim = fresh();
    const terrain = terrainOf(sim);
    const tinted = () => sim.landscapeEdits().tints.filter((value) => value !== NEUTRAL_TINT).length;
    // Every range under 4 is the centre cell alone.
    setVertexColors(sim.world, terrain, POINT, 3, DUSK, false);
    expect(tinted()).toBe(1);
    // Range 6: two rings, 1 + 6 + 12 cells.
    setVertexColors(sim.world, terrain, POINT, 6, DUSK, false);
    expect(tinted()).toBe(19);
    // A point off the map paints the part of its disc that lies on the map, here all of it.
    setVertexColors(sim.world, terrain, { hx: -40, hy: 8 }, 900, DUSK, false);
    expect(tinted()).toBe(CELLS * CELLS);
  });

  it("starts every cell from the author's tint, which a script write replaces and a save keeps", () => {
    // An 8x8 cell lane under the 16x16 node fixture: the top cell rows dark, the rest neutral.
    const tints = Array.from({ length: CELLS * CELLS }, (_, cell) =>
      cell < 2 * CELLS ? DARK : NEUTRAL_TINT,
    );
    const sim = new Simulation({ seed: 1, content: houseContent(), map: { ...map(), tints } });
    const terrain = terrainOf(sim);
    expect(sim.landscapeEdits().tints).toEqual(Uint32Array.from(tints));
    expect(sim.landscapeEdits().tintColumns).toBe(CELLS);
    expect(landscapeEditState(sim.world).tints.size).toBe(0);
    // Writing the author's own colour changes nothing; a reset over it is a real write.
    const version = sim.world.mutationVersion;
    setVertexColors(sim.world, terrain, { hx: 2, hy: 2 }, 3, DARK, false);
    expect(sim.world.mutationVersion).toBe(version);
    setVertexColors(sim.world, terrain, { hx: 2, hy: 2 }, 3, NEUTRAL_TINT, false);
    expect(landscapeEditState(sim.world).tints.size).toBe(1);
    const written = cellOfNode(2, 2);
    expect(sim.landscapeEdits().tints[written.cy * CELLS + written.cx]).toBe(NEUTRAL_TINT);
    expect(sim.landscapeEdits().tints[1]).toBe(DARK);
    const saved = parseSaveGame(JSON.parse(JSON.stringify(exportSaveGame(sim))));
    const restored = restoreSimulation(saved, { content: sim.content, map: { ...map(), tints } });
    expect(restored.landscapeEdits().tints).toEqual(sim.landscapeEdits().tints);
    expect(() => restoreSimulation(saved, { content: sim.content, map: map() })).toThrow(/mapFingerprint/);
  });

  it('applies a scripted tint whose point lies off the map', () => {
    const sim = missionSim(
      [
        {
          active: true,
          visible: false,
          successfullIf: SUCCESSFUL_IF.all,
          goals: [],
          results: [{ opcode: 'SetVertexColor', point: { hx: 255, hy: 255 }, range: 900, amount: DUSK }],
        },
      ],
      houseContent(),
      map(),
    );
    sim.run(LOAD_PASS);
    expect(sim.landscapeEdits().tints.every((value) => value === DUSK)).toBe(true);
    expect(sim.events.current().some((event) => event.kind === 'missionVertexColor')).toBe(true);
  });

  it('saves sparse edits and restores identical collision and detached presentation', () => {
    const sim = fresh();
    const terrain = terrainOf(sim);
    setLandscape(sim.world, ctxOf(sim), POINT, 2, 1);
    setBuildForbidden(sim.world, terrain, POINT, 2, true);
    setVertexColors(sim.world, terrain, POINT, 2, DUSK, false);
    const saved = parseSaveGame(JSON.parse(JSON.stringify(exportSaveGame(sim))));
    const restored = restoreSimulation(saved, { content: sim.content, map: map() });
    expect(restored.hashState()).toBe(sim.hashState());
    const { revision: _a, ...before } = sim.landscapeEdits();
    const { revision: _b, ...after } = restored.landscapeEdits();
    expect(after).toEqual(before);
    expect(
      dynamicBlockOverlay(restored.world, ctxOf(restored), terrainOf(restored)).has(
        terrainOf(restored).nodeAt(8, 8),
      ),
    ).toBe(false);
    // The restored world's layer and grid start from the saved edits and keep taking new ones.
    const restoredTerrain = terrainOf(restored);
    const probe = () =>
      placementProbe(restored.world, restored.content, restoredTerrain, typeHouse(restored.content, HUT));
    expect(probe().canPlace(5, 3)).toBe(true);
    expect(setLandscape(restored.world, ctxOf(restored), { hx: 3, hy: 3 }, 1, 0)).toBe(true);
    expect(probe().canPlace(5, 3)).toBe(false);
    expect(placementGridRebuilds(restored.world)).toBe(1);
    expect(restored.world.verifyCaches()).toEqual([]);
  });

  it('never resurrects a resource-backed initial placement after its resource is depleted', () => {
    const source = map();
    const sim = new Simulation({
      seed: 1,
      content: aiContent(),
      map: {
        ...source,
        landscapes: {
          types: [WALL],
          placements: [{ id: 0, typeId: 1, ...POINT, level: 0, resourceBacked: true }],
        },
      },
    });
    const resource = createResourceNode(sim.world, sim.content, {
      good: 1,
      x: 8,
      y: 8,
      remaining: 5,
      harvestAtomic: 24,
      landscapeId: 0,
    });
    if (resource === null) throw new Error('fixture resource');
    expect(sim.world.has(resource, LandscapeResource)).toBe(true);
    expect(sim.world.has(resource, Resource)).toBe(true);
    expect(landscapesWithin(sim.world, terrainOf(sim), POINT, 0)).toHaveLength(1);
    sim.world.destroy(resource);
    expect(landscapesWithin(sim.world, terrainOf(sim), POINT, 0)).toHaveLength(0);
    expect(sim.landscapeEdits().removed).toEqual([0]);
  });

  it('blocks an authored object only up to its level, and a scripted one at the level it is laid', () => {
    const heap = {
      typeId: 5,
      walk: [],
      build: [],
      groups: [],
      blockAreas: {
        walk: [
          [1, 0, 0, 1],
          [3, 1, 0, 1],
        ] as [number, number, number, number][],
        build: [],
      },
    };
    const sim = new Simulation({
      seed: 1,
      content: houseContent(),
      map: {
        ...map(),
        landscapes: { types: [heap], placements: [{ id: 0, typeId: 5, hx: 4, hy: 4, level: 1 }] },
      },
    });
    const terrain = terrainOf(sim);
    const walk = () => landscapeBlocks(sim.world, terrain).walk;
    expect(walk().has(terrain.nodeAt(4, 4))).toBe(true);
    expect(walk().has(terrain.nodeAt(5, 4))).toBe(false);
    expect(setLandscape(sim.world, ctxOf(sim), { hx: 10, hy: 10 }, 5, 3)).toBe(true);
    expect(walk().has(terrain.nodeAt(10, 10))).toBe(true);
    expect(walk().has(terrain.nodeAt(11, 10))).toBe(true);
    expect(sim.world.verifyCaches()).toEqual([]);
  });

  it('spawns mine stock at the requested level and removes linked resources without spill', () => {
    const source = map();
    const mine = {
      typeId: 3,
      walk: WALL.walk,
      build: WALL.build,
      groups: [],
      resource: {
        good: 4,
        remaining: 10,
        harvestAtomic: 25,
        deposit: { initial: 10, levels: 10 },
      },
    };
    const sim = new Simulation({
      seed: 1,
      content: aiContent(),
      map: { ...source, landscapes: { types: [WALL, mine], placements: [] } },
    });
    expect(setLandscape(sim.world, ctxOf(sim), POINT, 3, 3)).toBe(true);
    const [resource] = [...sim.world.query(Resource)];
    if (resource === undefined) throw new Error('mine spawned');
    expect(sim.world.get(resource, Resource).remaining).toBe(3);
    const removed: number[] = [];
    removeLandscapes(sim.world, ctxOf(sim), terrainOf(sim), POINT, 0, undefined, (entity) =>
      removed.push(entity),
    );
    expect(removed).toEqual([resource]);
    expect(sim.world.isAlive(resource)).toBe(false);
    expect(sim.landscapeEdits().added).toEqual([]);
    expect(dynamicBlockOverlay(sim.world, ctxOf(sim), terrainOf(sim)).size).toBe(0);
  });

  it('lays a goods heap of the requested level for a good landscape and removes it as a resource', () => {
    const source = map();
    const shoes = { typeId: 3, walk: [], build: [], groups: [], good: { goodId: 'tool_wooden' } };
    const unknown = { typeId: 4, walk: [], build: [], groups: [], good: { goodId: 'unobtainium' } };
    const sim = new Simulation({
      seed: 1,
      content: aiContent(),
      map: { ...source, landscapes: { types: [WALL, shoes, unknown], placements: [] } },
    });
    const toolWooden = sim.content.goods.find((good) => good.id === 'tool_wooden')?.typeId;
    if (toolWooden === undefined) throw new Error('fixture good');
    expect(setLandscape(sim.world, ctxOf(sim), POINT, 3, 3)).toBe(true);
    const [heap] = [...sim.world.query(Stockpile, LandscapeResource)];
    if (heap === undefined) throw new Error('heap laid');
    expect([...sim.world.get(heap, Stockpile).amounts]).toEqual([[toolWooden, 3]]);
    expect(sim.world.has(heap, ResourceFootprint)).toBe(false);
    expect(sim.landscapeEdits().added).toEqual([
      { id: 0, typeId: 3, ...POINT, level: 3, resourceBacked: true },
    ]);
    // The heap owns the placement: reaping it after the last pickup retires the placement with it.
    sim.world.destroy(heap);
    expect(sim.landscapeEdits().added).toEqual([]);
    // A good the world's content lacks cannot be laid, and leaves the world as it was.
    expect(setLandscape(sim.world, ctxOf(sim), POINT, 4, 1)).toBe(false);
    expect([...sim.world.query(Stockpile)]).toEqual([]);
  });

  it('evaluates landscape presence after a preceding mission removes the object', () => {
    const sim = missionSim(
      [
        {
          active: true,
          visible: false,
          successfullIf: SUCCESSFUL_IF.all,
          goals: [],
          results: [{ opcode: 'RemoveLandscape', point: POINT }],
        },
        {
          active: true,
          visible: false,
          successfullIf: 3,
          goals: [{ opcode: 'IsAnyLandscapeOnPoint', point: POINT }],
          results: [{ opcode: 'Exit' }],
        },
      ],
      houseContent(),
      map(),
    );
    sim.run(LOAD_PASS);
    expect(sim.events.current().some((e) => e.kind === 'missionExit')).toBe(true);
  });
});
