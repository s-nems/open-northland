import { existsSync } from 'node:fs';
import { TERRAIN_BLOCKED, TERRAIN_IMPASSABLE } from '@open-northland/content/catalog/terrain';
import type { ContentIr } from '@open-northland/content/ir/rows';
import {
  bridgeDeckCells,
  buildCollisionTerrain,
  isBridgeRecord,
} from '@open-northland/content/map/collision';
import { mapChestSpawns } from '@open-northland/content/map/resources';
import {
  footprintCellDx,
  fullStateBlockAreaCells,
  GROUND_WATER,
  HALF_CELLS_PER_CELL,
  type LandscapeBlockArea,
  type TerrainMapFile,
} from '@open-northland/data';
import { buildTerrainGraph, components, findPath, type NodeId, systems } from '@open-northland/sim';
import { newWorldSim } from '@open-northland/world/game/world/build';
import { describe, expect, it } from 'vitest';
import { hasRealIr, loadContentUnderTest, mapIds, rawIrUnderTest, servedTerrain } from '../helpers.js';
import { realMapPath } from '../real-map-world.js';

/** A hang guard for reading every map, with room for a loaded machine. */
const MAP_PARSE_TIMEOUT_MS = 180_000;

const WOODEN_CHEST_LOGIC_TYPE = 85;
const MAGICAL_CHEST_LOGIC_TYPE = 86;

/**
 * The walking ground our collision join makes of a decoded map: what the format's own checks cannot see
 * (`map-start-check.test.ts` reads every map whole and resolves each name it carries). The ground
 * rules run on the maps that show them, not on the corpus.
 */

/** A map of islands joined by bridges of both kinds. */
const BRIDGE_MAP = 'zgielk2';
/** Maps of several islands and rock-cut shores. */
const GROUND_MAPS: readonly string[] = [BRIDGE_MAP, 'mroczny_swiat'];

/** A bridge of {@link BRIDGE_MAP}: its `[GfxLandscape]` EditName and the half-cell node the map places it
 *  on. A map that moves it fails the placement assertion, not the routing one. */
const CROSSING = { object: 'bridge small 01', hx: 224, hy: 71 } as const;
/** How far past a deck's end to look for its bank, in half-cell rows. Deep enough to clear the
 *  abutment's own build margin, shallow enough to stay on the near shore. */
const BANK_SEARCH_ROWS = 16;

/** Every map, read as it is walked: the decoded corpus does not fit a test worker's heap at once. */
function* parsedMaps(): Generator<readonly [string, TerrainMapFile]> {
  for (const id of mapIds()) yield [id, servedTerrain(id)];
}

/** The deck nodes on `grid` of every bridge the map places. */
function bridgeDecks(
  map: TerrainMapFile,
  ir: ContentIr,
  grid: ReturnType<typeof buildCollisionTerrain>,
): Set<number> {
  const bridges = new Map((ir.landscapeGfx ?? []).filter(isBridgeRecord).map((g) => [g.editName ?? '', g]));
  const { objects } = map;
  const nodes = new Set<number>();
  for (let i = 0; i + 2 < objects.placements.length; i += 3) {
    const bridge = bridges.get(objects.types[objects.placements[i + 2] ?? 0] ?? '');
    if (bridge === undefined) continue;
    const hx = objects.placements[i] ?? 0;
    const hy = objects.placements[i + 1] ?? 0;
    const deck = bridgeDeckCells(
      fullStateBlockAreaCells(bridge.walkBlockAreas as readonly LandscapeBlockArea[]),
      fullStateBlockAreaCells(bridge.buildBlockAreas as readonly LandscapeBlockArea[]),
    );
    for (const c of deck) {
      const x = hx + footprintCellDx(hy, c);
      const y = hy + c.dy;
      if (x >= 0 && y >= 0 && x < grid.width && y < grid.height) nodes.add(y * grid.width + x);
    }
  }
  return nodes;
}

describe.runIf(hasRealIr() && existsSync(realMapPath(BRIDGE_MAP)))('the ground of a decoded map', () => {
  it(
    'the chest join finds both chest records, and every map authors a known type on every chest',
    () => {
      // The sim opens a chest empty when its authored type is not in the contents table, so a gap there
      // turns a treasure into nothing with no symptom. The table's empty rows hold the types maps author
      // on chests their scripts pay for: mod maps author 13, original campaign maps 100
      // (wonder-campaign_03_02 adds stone and coin once `ChestNearPos` sees the chest opened).
      const ir = rawIrUnderTest() as ContentIr;
      const chestRecords = (ir.landscapeGfx ?? []).filter(
        (g) => g.logicType === WOODEN_CHEST_LOGIC_TYPE || g.logicType === MAGICAL_CHEST_LOGIC_TYPE,
      );
      expect(chestRecords.map((g) => g.editName).sort()).toEqual(['chest magical', 'chest wooden']);
      let chests = 0;
      const unknown = new Set<number>();
      for (const [, map] of parsedMaps()) {
        for (const chest of mapChestSpawns(map.objects, ir)) {
          chests++;
          if (!systems.CHEST_CONTENTS.has(chest.contents)) unknown.add(chest.contents);
        }
      }
      expect(chests).toBeGreaterThan(0);
      expect(
        [...unknown].sort((a, b) => a - b),
        'chest types the table does not know',
      ).toEqual([]);
    },
    MAP_PARSE_TIMEOUT_MS,
  );

  it('carries a decoded fish table through terrain assembly into persistent sim entities', async () => {
    const authored = servedTerrain(BRIDGE_MAP);
    const { merge } = await loadContentUnderTest();
    const sim = newWorldSim(1, buildCollisionTerrain(authored, rawIrUnderTest() as ContentIr), merge.content);
    const entities = [...sim.world.query(components.FishSwarm, components.Position)];
    expect(entities).toHaveLength(authored.fishSwarms.length);
    const [first] = entities;
    const [source] = authored.fishSwarms;
    if (first === undefined || source === undefined) throw new Error('first authored swarm missing');
    const water = authored.continents[source.hy * authored.width * HALF_CELLS_PER_CELL + source.hx];
    expect(sim.world.get(first, components.FishSwarm)).toMatchObject({
      count: source.count,
      continent: water,
    });
  });

  // A map's continents number each node's region of one ground kind, 0 for void and for pockets too
  // small to number. A continent can run through the map frame or across an edge a rock triangle cuts,
  // where no walker or ship passes, so a ground component may split a continent, never hold two. With
  // the map's objects stripped, a regression in the ground classes or the edge rule welds them.
  it.each(GROUND_MAPS)('never joins two computed continents of %s into one ground component', async (id) => {
    const { merge } = await loadContentUnderTest();
    const { objects: _objects, ...ground } = servedTerrain(id);
    const graph = buildTerrainGraph(
      merge.content,
      buildCollisionTerrain(ground, rawIrUnderTest() as ContentIr),
    );
    const continentsOf = new Map<number, Set<number>>();
    for (let i = 0; i < graph.nodeCount; i++) {
      const node = i as NodeId;
      const continent = ground.continents[i] ?? 0;
      // A node no mover stands on, the frame's among them, belongs to no component.
      if (continent === 0 || !(graph.isWalkable(node) || graph.isWater(node))) continue;
      const component = graph.componentOf(node);
      continentsOf.set(component, (continentsOf.get(component) ?? new Set()).add(continent));
    }
    expect(continentsOf.size).toBeGreaterThan(1);
    expect([...continentsOf.values()].filter((held) => held.size > 1)).toEqual([]);
  });

  // A bridge's deck is the build area enclosed by its parapet outline, not the pier stonework outside
  // the rails. It walks over any ground class, open water included, so no map from this corpus needs
  // painted land under a crossing.
  it('walks every bridge deck, including deck nodes over open water', () => {
    const ir = rawIrUnderTest() as ContentIr;
    const map = servedTerrain(BRIDGE_MAP);
    const grid = buildCollisionTerrain(map, ir);
    const deck = [...bridgeDecks(map, ir, grid)];
    expect(deck.filter((node) => map.lattice.kinds[node] === GROUND_WATER).length).toBeGreaterThan(0);
    // Another object's body over the deck legitimately keeps its own cell shut as blocked.
    expect(deck.filter((node) => grid.typeIds[node] === TERRAIN_IMPASSABLE)).toEqual([]);
  });

  // The other half of the same join: a deck may open over water and nothing else. The pier rows and
  // abutment stonework in a bridge's build block sit outside the parapets, over the water; those cells
  // must stay shut.
  it('leaves the water beside every bridge closed', () => {
    const ir = rawIrUnderTest() as ContentIr;
    const map = servedTerrain(BRIDGE_MAP);
    const grid = buildCollisionTerrain(map, ir, { objectBlocks: 'bridgeDecks' });
    const deck = bridgeDecks(map, ir, grid);
    const strays: number[] = [];
    for (let node = 0; node < grid.typeIds.length; node++) {
      const type = grid.typeIds[node];
      if (map.lattice.kinds[node] !== GROUND_WATER || deck.has(node)) continue;
      if (type !== TERRAIN_IMPASSABLE && type !== TERRAIN_BLOCKED) strays.push(node);
    }
    expect(strays).toEqual([]);
  });

  // A bridge is a parapet outline whose corridor runs over cells the mapmaker painted half land, half
  // water; the collision join has to keep both open at once or the deck stops being a crossing.
  it('joins the two banks of a bridge over its deck', async () => {
    const { merge } = await loadContentUnderTest();
    const ir = rawIrUnderTest() as ContentIr;
    const map = servedTerrain(BRIDGE_MAP);
    const { objects } = map;
    const typeIndex = objects.types.indexOf(CROSSING.object);
    expect(typeIndex, `${BRIDGE_MAP} no longer places '${CROSSING.object}'`).toBeGreaterThanOrEqual(0);
    let placed = false;
    for (let i = 0; i + 2 < objects.placements.length; i += 3) {
      if (objects.placements[i + 2] !== typeIndex) continue;
      if (objects.placements[i] === CROSSING.hx && objects.placements[i + 1] === CROSSING.hy) placed = true;
    }
    expect(placed, `'${CROSSING.object}' no longer sits at (${CROSSING.hx},${CROSSING.hy})`).toBe(true);

    const gfx = ir.landscapeGfx?.find((g) => g.editName === CROSSING.object);
    const deck = fullStateBlockAreaCells(gfx?.walkBlockAreas as readonly LandscapeBlockArea[] | undefined);
    expect(deck.length, `'${CROSSING.object}' has no walk area to cross`).toBeGreaterThan(0);
    const dys = deck.map((c) => c.dy);
    const dxs = deck.map((c) => c.dx);
    const [minDy, maxDy] = [Math.min(...dys), Math.max(...dys)];
    const [minDx, maxDx] = [Math.min(...dxs), Math.max(...dxs)];

    const grid = buildCollisionTerrain(map, ir);
    const graph = buildTerrainGraph(merge.content, grid);
    const walkableAt = (dx: number, dy: number): NodeId | null => {
      const x = CROSSING.hx + footprintCellDx(CROSSING.hy, { dx, dy });
      const y = CROSSING.hy + dy;
      if (x < 0 || y < 0 || x >= grid.width || y >= grid.height) return null;
      const node = graph.nodeAt(x, y);
      return graph.isWalkable(node) ? node : null;
    };
    /** The first walkable node past one end of the deck, scanning outwards across its width. */
    const bank = (from: number, step: number): NodeId | null => {
      for (let k = 1; k <= BANK_SEARCH_ROWS; k++) {
        for (let dx = minDx; dx <= maxDx; dx++) {
          const node = walkableAt(dx, from + step * k);
          if (node !== null) return node;
        }
      }
      return null;
    };
    const near = bank(minDy, -1);
    const far = bank(maxDy, 1);
    expect(near, 'no walkable node past the deck’s far end').not.toBeNull();
    expect(far, 'no walkable node past the deck’s near end').not.toBeNull();
    if (near === null || far === null) return;

    const route = findPath(graph, near, far);
    expect(route, 'the two banks no longer route into each other').not.toBeNull();
    // The route crosses the deck rather than walking round the whole water body.
    const overDeck = (route ?? []).some((node) => {
      const dy = Math.floor(node / grid.width) - CROSSING.hy;
      if (dy < minDy || dy > maxDy) return false;
      const x = node % grid.width;
      return (
        x >= CROSSING.hx + footprintCellDx(CROSSING.hy, { dx: minDx, dy }) &&
        x <= CROSSING.hx + footprintCellDx(CROSSING.hy, { dx: maxDx, dy })
      );
    });
    expect(overDeck, 'the banks connect somewhere else, not over this deck').toBe(true);
  });
});
