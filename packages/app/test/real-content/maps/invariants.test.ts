import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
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
import { MetaDocument } from '@open-northland/map-format';
import { buildTerrainGraph, components, findPath, type NodeId, systems } from '@open-northland/sim';
import { newWorldSim } from '@open-northland/world/game/world/build';
import { describe, expect, it } from 'vitest';
import {
  hasRealIr,
  loadContentUnderTest,
  mapIds,
  mapsDir,
  rawIrUnderTest,
  servedTerrain,
} from '../helpers.js';
import { realLoweredScripts } from '../real-map-world.js';

/**
 * Cross-file invariants between the decoded maps (`<content>/maps/*.json`) and the IR - the seam a
 * document's own schema cannot see: a map is only playable when every placed-object name it carries
 * resolves in the SAME pipeline run's ir.json, and every chest it places authors a type the sim's
 * contents table knows. Every map is also run through the real loader, so a truncated or lane-skewed
 * emit fails here instead of at first open in the browser. Skips without generated content (see
 * `helpers.ts`).
 */

/** Loading every map takes seconds; whichever test loads first pays it once. Sized as a hang-guard
 *  with room for a CPU-contended full parallel run, not as a benchmark. */
const MAP_PARSE_TIMEOUT_MS = 180_000;

const WOODEN_CHEST_LOGIC_TYPE = 85;
const MAGICAL_CHEST_LOGIC_TYPE = 86;
/** Building every graph of the corpus takes tens of seconds; sized as a hang guard. */
const CORPUS_GRAPH_TIMEOUT_MS = 600_000;

/** Named crossings from the owned corpus: map id, `[GfxLandscape]` EditName, and the half-cell node
 *  the map places it on. A corpus that moves one fails the placement assertion, not the routing one. */
const CROSSINGS = [
  { map: 'zgielk2', object: 'bridge small 01', hx: 224, hy: 71 },
  { map: 'zgielk2', object: 'bridge wood 02', hx: 66, hy: 89 },
] as const;
/** How far past a deck's end to look for its bank, in half-cell rows. Deep enough to clear the
 *  abutment's own build margin, shallow enough to stay on the near shore. */
const BANK_SEARCH_ROWS = 16;

/** Every map, read as it is walked: the decoded corpus does not fit a test worker's heap at once. */
function* parsedMaps(): Generator<readonly [string, TerrainMapFile]> {
  for (const id of mapIds()) yield [id, servedTerrain(id)];
}

describe.runIf(hasRealIr() && existsSync(mapsDir()))('decoded map invariants', () => {
  it(
    'ships at least one decoded map and every one passes the loader',
    () => {
      // parsedMaps() throws on the first refused document.
      let read = 0;
      for (const _ of parsedMaps()) read++;
      expect(read).toBeGreaterThan(0);
    },
    MAP_PARSE_TIMEOUT_MS,
  );

  it('every script document lowers over the IR and most maps carry a Human slot', () => {
    const scripts = realLoweredScripts();
    // The corpus ships playerdata on ~115 of the 125 maps; a run emitting none means the script
    // stage silently broke, not that the sources lost their rosters.
    expect(scripts.length).toBeGreaterThan(50);
    let withHumanSeat = 0;
    let withMultiplayerTable = 0;
    for (const [, { script }] of scripts) {
      if (script.players.some((p) => p.type === 'human')) withHumanSeat++;
      if (script.multiplayer !== undefined) withMultiplayerTable++;
    }
    expect(withHumanSeat).toBeGreaterThan(50);
    // ~45 corpus maps author a [multiplayer] lobby table (player.inc/misc.inc/map.ini/map.cif);
    // zero means the section reader silently broke.
    expect(withMultiplayerTable).toBeGreaterThan(30);
  });

  it('every meta document passes its schema and most maps carry a maptype', () => {
    const files = readdirSync(mapsDir())
      .filter((f) => f.endsWith('.meta.json'))
      .sort();
    expect(files.length).toBeGreaterThan(100);
    let typed = 0;
    for (const f of files) {
      const meta = MetaDocument.parse(JSON.parse(readFileSync(resolve(mapsDir(), f), 'utf8')));
      if (meta.listing.types.length > 0) typed++;
    }
    // Every corpus map declares a maptype; a run emitting none means the header reader silently
    // broke, which would list every map in every menu.
    expect(typed).toBeGreaterThan(100);
  });

  it(
    'every placed landscape object name on every map resolves in the IR landscapeGfx table',
    () => {
      // The collision/resource joins key placed objects by their [GfxLandscape] editName; a name the
      // IR lacks silently drops the object (no footprint, no resource) instead of erroring.
      const irRaw = rawIrUnderTest() as { landscapeGfx?: readonly { editName: string }[] };
      const known = new Set((irRaw.landscapeGfx ?? []).map((g) => g.editName));
      expect(known.size).toBeGreaterThan(0);
      for (const [id, map] of parsedMaps()) {
        const unknown = (map.objects?.types ?? []).filter((n) => !known.has(n));
        expect(unknown, `map ${id} places objects absent from ir.json landscapeGfx`).toEqual([]);
      }
    },
    MAP_PARSE_TIMEOUT_MS,
  );

  it(
    'every authored vehicle names a type the IR carries, and every crew row sits on one of them',
    async () => {
      // A crew row names its vehicle by the half-cell the `setvehicle` placed it on, so a coordinate no
      // vehicle stands on would strand the settler.
      const { real } = await loadContentUnderTest();
      const known = new Set(real.vehicles.flatMap((v) => [v.id, v.name ?? v.id]));
      let crews = 0;
      for (const [id, { entities }] of realLoweredScripts()) {
        const placed = entities.vehicles;
        const unknown = placed.map((v) => v.type).filter((t) => !known.has(t));
        expect(unknown, `map ${id} places vehicle types absent from ir.json`).toEqual([]);
        const spots = new Set(placed.map((v) => `${v.hx},${v.hy}`));
        for (const human of entities.humans) {
          const crew = human.boardVehicleAt;
          if (crew === undefined) continue;
          crews++;
          expect(spots.has(`${crew.hx},${crew.hy}`), `map ${id} crews a vehicle no setvehicle placed`).toBe(
            true,
          );
        }
      }
      expect(crews).toBeGreaterThan(0);
    },
    MAP_PARSE_TIMEOUT_MS,
  );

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
  it(
    'carries a decoded fish table through terrain assembly into persistent sim entities',
    async () => {
      let authored: TerrainMapFile | undefined;
      for (const [, map] of parsedMaps()) {
        if (map.fishSwarms.length === 0) continue;
        authored = map;
        break;
      }
      if (authored === undefined) throw new Error('no decoded map carries a fish table');
      const { merge } = await loadContentUnderTest();
      const sim = newWorldSim(
        1,
        buildCollisionTerrain(authored, rawIrUnderTest() as ContentIr),
        merge.content,
      );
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
    },
    MAP_PARSE_TIMEOUT_MS,
  );

  // A map's continents number each node's region of one ground kind, 0 for void and for pockets too
  // small to number. A continent can run through the map frame or across an edge a rock triangle cuts,
  // where no walker or ship passes, so a ground component may split a continent, never hold two. With
  // the map's objects stripped, a regression in the ground classes or the edge rule welds them.
  it(
    'never joins two computed continents into one ground component',
    async () => {
      const { merge } = await loadContentUnderTest();
      const ir = rawIrUnderTest() as ContentIr;
      const welds: string[] = [];
      let compared = 0;
      for (const [id, map] of parsedMaps()) {
        const continents = map.continents;
        compared++;
        const { objects: _objects, ...ground } = map;
        const graph = buildTerrainGraph(merge.content, buildCollisionTerrain(ground, ir));
        const continentsOf = new Map<number, Map<number, number>>();
        for (let i = 0; i < graph.nodeCount; i++) {
          const node = i as NodeId;
          const continent = continents[i] ?? 0;
          // A node no mover stands on, the frame's among them, belongs to no component.
          if (continent === 0 || !(graph.isWalkable(node) || graph.isWater(node))) continue;
          const component = graph.componentOf(node);
          let held = continentsOf.get(component);
          if (held === undefined) {
            held = new Map();
            continentsOf.set(component, held);
          }
          held.set(continent, (held.get(continent) ?? 0) + 1);
        }
        for (const held of continentsOf.values()) {
          if (held.size > 1) welds.push(`${id}: continents ${[...held.keys()].join(', ')}`);
        }
      }
      expect(compared).toBeGreaterThan(0);
      expect(welds).toEqual([]);
    },
    CORPUS_GRAPH_TIMEOUT_MS,
  );

  // A bridge's deck is the build area enclosed by its parapet outline, not the pier stonework outside
  // the rails. It walks over any ground class, open water included, so no map from this corpus needs
  // painted land under a crossing.
  it(
    'walks every bridge deck, including deck nodes over open water',
    () => {
      const ir = rawIrUnderTest() as ContentIr;
      const bridges = new Map(
        (ir.landscapeGfx ?? []).filter(isBridgeRecord).map((g) => [g.editName ?? '', g]),
      );
      let placements = 0;
      let waterDeckNodes = 0;
      const impassable: string[] = [];
      for (const [id, map] of parsedMaps()) {
        const { objects } = map;
        const grid = buildCollisionTerrain(map, ir);
        for (let i = 0; i + 2 < objects.placements.length; i += 3) {
          const name = objects.types[objects.placements[i + 2] ?? 0] ?? '';
          const gfx = bridges.get(name);
          if (gfx === undefined) continue;
          placements++;
          const hx = objects.placements[i] ?? 0;
          const hy = objects.placements[i + 1] ?? 0;
          const deck = bridgeDeckCells(
            fullStateBlockAreaCells(gfx.walkBlockAreas as readonly LandscapeBlockArea[]),
            fullStateBlockAreaCells(gfx.buildBlockAreas as readonly LandscapeBlockArea[]),
          );
          for (const c of deck) {
            const x = hx + footprintCellDx(hy, c);
            const y = hy + c.dy;
            if (x < 0 || y < 0 || x >= grid.width || y >= grid.height) continue;
            const node = y * grid.width + x;
            // Another object's body over the deck legitimately keeps its own cell shut.
            if (grid.typeIds[node] === TERRAIN_BLOCKED) continue;
            if (grid.typeIds[node] === TERRAIN_IMPASSABLE) impassable.push(`${id} ${name} (${x},${y})`);
            if (map.lattice.kinds[node] === GROUND_WATER) waterDeckNodes++;
          }
        }
      }
      expect(placements).toBeGreaterThan(0);
      expect(waterDeckNodes).toBeGreaterThan(0);
      expect(impassable).toEqual([]);
    },
    CORPUS_GRAPH_TIMEOUT_MS,
  );

  // The other half of the same join: a deck may open over water and nothing else. The pier rows and
  // abutment stonework in a bridge's build block sit outside the parapets, over the water; those cells
  // must stay shut.
  it(
    'leaves the water beside every bridge closed',
    () => {
      const ir = rawIrUnderTest() as ContentIr;
      const bridges = new Map(
        (ir.landscapeGfx ?? []).filter(isBridgeRecord).map((g) => [g.editName ?? '', g]),
      );
      const strays: string[] = [];
      let waterDeckNodes = 0;
      for (const [id, map] of parsedMaps()) {
        const { objects } = map;
        const grid = buildCollisionTerrain(map, ir, { objectBlocks: 'bridgeDecks' });
        const deckNodes = new Set<number>();
        for (let i = 0; i + 2 < objects.placements.length; i += 3) {
          const name = objects.types[objects.placements[i + 2] ?? 0] ?? '';
          const bridge = bridges.get(name);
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
            if (x >= 0 && y >= 0 && x < grid.width && y < grid.height) deckNodes.add(y * grid.width + x);
          }
        }
        for (let node = 0; node < grid.typeIds.length; node++) {
          if (map.lattice.kinds[node] !== GROUND_WATER) continue;
          const type = grid.typeIds[node];
          if (type === TERRAIN_IMPASSABLE || type === TERRAIN_BLOCKED) continue;
          if (deckNodes.has(node)) {
            waterDeckNodes++;
            continue;
          }
          const x = node % grid.width;
          const y = Math.floor(node / grid.width);
          strays.push(`${id} (${x},${y})`);
        }
      }
      expect(waterDeckNodes).toBeGreaterThan(0);
      expect(strays).toEqual([]);
    },
    CORPUS_GRAPH_TIMEOUT_MS,
  );

  // A bridge is a parapet outline whose corridor runs over cells the mapmaker painted half land, half
  // water; the collision join has to keep both open at once or the deck stops being a crossing.
  for (const crossing of CROSSINGS) {
    it(
      `${crossing.object} on ${crossing.map} joins its two banks over the deck`,
      async () => {
        const { merge } = await loadContentUnderTest();
        const ir = rawIrUnderTest() as ContentIr;
        if (!mapIds().includes(crossing.map)) throw new Error(`no decoded ${crossing.map}`);
        const map = servedTerrain(crossing.map);
        const { objects } = map;
        const typeIndex = objects.types.indexOf(crossing.object);
        expect(typeIndex, `${crossing.map} no longer places '${crossing.object}'`).toBeGreaterThanOrEqual(0);
        let placed = false;
        for (let i = 0; i + 2 < objects.placements.length; i += 3) {
          if (objects.placements[i + 2] !== typeIndex) continue;
          if (objects.placements[i] === crossing.hx && objects.placements[i + 1] === crossing.hy)
            placed = true;
        }
        expect(placed, `'${crossing.object}' no longer sits at (${crossing.hx},${crossing.hy})`).toBe(true);

        const gfx = ir.landscapeGfx?.find((g) => g.editName === crossing.object);
        const deck = fullStateBlockAreaCells(
          gfx?.walkBlockAreas as readonly LandscapeBlockArea[] | undefined,
        );
        expect(deck.length, `'${crossing.object}' has no walk area to cross`).toBeGreaterThan(0);
        const dys = deck.map((c) => c.dy);
        const dxs = deck.map((c) => c.dx);
        const [minDy, maxDy] = [Math.min(...dys), Math.max(...dys)];
        const [minDx, maxDx] = [Math.min(...dxs), Math.max(...dxs)];

        const grid = buildCollisionTerrain(map, ir);
        const graph = buildTerrainGraph(merge.content, grid);
        const walkableAt = (dx: number, dy: number): NodeId | null => {
          const x = crossing.hx + footprintCellDx(crossing.hy, { dx, dy });
          const y = crossing.hy + dy;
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
          const dy = Math.floor(node / grid.width) - crossing.hy;
          if (dy < minDy || dy > maxDy) return false;
          const x = node % grid.width;
          return (
            x >= crossing.hx + footprintCellDx(crossing.hy, { dx: minDx, dy }) &&
            x <= crossing.hx + footprintCellDx(crossing.hy, { dx: maxDx, dy })
          );
        });
        expect(overDeck, 'the banks connect somewhere else, not over this deck').toBe(true);
      },
      MAP_PARSE_TIMEOUT_MS,
    );
  }
});
