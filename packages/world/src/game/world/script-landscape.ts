import { GATHERERS } from '@open-northland/content/catalog/ids/index';
import type { ContentIr } from '@open-northland/content/ir/rows';
import {
  buildCollisionTerrain,
  listsBridge,
  patchedCollisionTerrain,
} from '@open-northland/content/map/collision';
import {
  gateCounterpartName,
  playerWallRows,
  scaledWallRules,
  wallConstructionBill,
  wallStrengthScales,
} from '@open-northland/content/map/palisade-rows';
import { forEachPlacement } from '@open-northland/content/map/placements';
import {
  berryBushRecordByName,
  chestKindByLogicType,
  groundGoodByObjectName,
  harvestGoodByObjectName,
} from '@open-northland/content/map/resources';
import {
  type FootprintCell,
  fullStateBlockAreaCells,
  type NodeBox,
  PLACEMENT_STRIDE,
  STONE_WALL_PIECES,
  type TerrainMapFile,
} from '@open-northland/data';
import {
  LandscapePlacements,
  type LandscapeRemovalGroup,
  type ScriptLandscapeType,
  type TerrainMap,
} from '@open-northland/sim';
import { withRecordDeposit } from '../sandbox/map-spawn.js';
import { resourceSpecFor } from '../sandbox/place/index.js';

// Original behavior: each group removal matches these exact GfxLandscape EditNames. The shipped result
// reference lists FX1 with small fire and smoke and Smoke without small fire or land waves; the original
// does not.
const REMOVAL_NAMES: Readonly<Record<LandscapeRemovalGroup, readonly string[]>> = {
  blocker: ['block'],
  wave: ['fx wave', 'fx wave land'],
  fx1: ['fx fog', 'fx fog waterfall', 'fx fog waterfall00', 'fx waterfall'],
  fx2: [
    'fx fire',
    'fx fire 2',
    'fx fire house 0',
    'fx fire house 1',
    'fx fire house 2',
    'fx fire small',
    'fx smoke',
  ],
  smoke: [
    'fx smoke',
    'fx fire',
    'fx fire 2',
    'fx fire small',
    'fx wave land',
    'fx fire incense',
    'fx fog',
    'fx fog waterfall',
    'fx fog waterfall00',
    'fx waterfall',
  ],
};

/** Original behavior: the construction-sign goal looks for the graphic of exactly this EditName. */
const CONSTRUCTION_SIGN_NAME = 'player10 construction sign';

export function scriptLandscapeTypes(ir: ContentIr): ScriptLandscapeType[] {
  const harvestByName = harvestGoodByObjectName(ir);
  const groundGoodByName = groundGoodByObjectName(ir);
  const chestKindByType = chestKindByLogicType(ir);
  const bushByName = berryBushRecordByName(ir);
  const wallByType = playerWallRows(ir);
  const wallScales = wallStrengthScales(ir);
  const goodTypeOf = new Map((ir.goods ?? []).map((good) => [good.id, good.typeId]));
  const pieceByName = new Map(STONE_WALL_PIECES.map((piece) => [piece.name, piece]));
  const gfxByName = new Map(
    (ir.landscapeGfx ?? []).flatMap((row) =>
      row.editName === undefined ? [] : [[row.editName, row.index] as const],
    ),
  );
  const gatherers = new Map(GATHERERS.map((g) => [g.id, g]));
  const logicTypes = new Map((ir.landscape ?? []).map((t) => [t.typeId, t]));
  return (ir.landscapeGfx ?? []).map((g) => {
    const logic = logicTypes.get(g.logicType);
    const name = g.editName?.trim().toLowerCase() ?? '';
    const groups = (Object.keys(REMOVAL_NAMES) as LandscapeRemovalGroup[]).filter((group) =>
      REMOVAL_NAMES[group].includes(name),
    );
    const ref = g.editName === undefined ? undefined : harvestByName.get(g.editName);
    const gatherer = ref === undefined ? undefined : gatherers.get(ref.goodId);
    const chestKind = chestKindByType.get(g.logicType);
    const bush = g.editName === undefined ? undefined : bushByName.get(g.editName);
    const goodId = g.editName === undefined ? undefined : groundGoodByName.get(g.editName);
    const wall = wallByType.get(g.logicType);
    const counterpartName = wall === undefined ? undefined : gateCounterpartName(wall, g.editName ?? '');
    const wallScale = wallScales.get(g.index) ?? 1;
    // An open gate joins where its closed state does.
    const piece =
      wall === undefined
        ? undefined
        : pieceByName.get(wall.role === 'gateOpen' ? (counterpartName ?? '') : (g.editName ?? ''));
    const counterpartGfxIndex = counterpartName === undefined ? undefined : gfxByName.get(counterpartName);
    let resource: ScriptLandscapeType['resource'];
    if (gatherer !== undefined && ref !== undefined) {
      const { x: _x, y: _y, ...spec } = withRecordDeposit(resourceSpecFor(gatherer, 0, 0), ref);
      resource = { ...spec, gfxIndex: g.index };
    }
    return {
      typeId: g.index,
      walk: fullStateBlockAreaCells(g.walkBlockAreas),
      build: fullStateBlockAreaCells(g.buildBlockAreas),
      // A wall's level is its hitpoints, not a size, so a wall always blocks whole.
      ...(wall === undefined
        ? { blockAreas: { walk: g.walkBlockAreas ?? [], build: g.buildBlockAreas ?? [] } }
        : {}),
      groups,
      ...(name === CONSTRUCTION_SIGN_NAME ? { constructionSign: true } : {}),
      ...(logic?.maxValency === undefined
        ? {}
        : { maxLevel: Math.min(g.maxValency ?? logic.maxValency, logic.maxValency) }),
      ...(logic === undefined
        ? {}
        : {
            ground: {
              anywhere: logic.allowedOnEverything === true,
              land: logic.allowedOnLand === true,
              water: logic.allowedOnWater === true,
            },
          }),
      ...(g.attachAreas === undefined || g.attachAreas.length === 0
        ? {}
        : { attach: g.attachAreas.flatMap(([dx, dy, run]) => attachRun(dx, dy, run)) }),
      ...(resource === undefined ? {} : { resource }),
      ...(bush === undefined ? {} : { bush }),
      ...(chestKind === undefined ? {} : { chest: { kind: chestKind, gfxIndex: g.index } }),
      ...(goodId === undefined ? {} : { good: { goodId } }),
      ...(wall === undefined
        ? {}
        : {
            wall: {
              ...scaledWallRules(wall, wallScale),
              construction: wallConstructionBill(wall).flatMap(({ goodId, amount }) => {
                const goodType = goodTypeOf.get(goodId);
                return goodType === undefined ? [] : [{ goodType, amount }];
              }),
              ...(counterpartGfxIndex === undefined
                ? {}
                : { gate: { open: wall.role === 'gateOpen', counterpartGfxIndex } }),
              ...(piece === undefined ? {} : { joints: piece.joints }),
            },
          }),
    };
  });
}

function attachRun(dx: number, dy: number, run: number): FootprintCell[] {
  return Array.from({ length: Math.max(0, run) }, (_, i) => ({ dx: dx + i, dy }));
}

/** Scripted objects own their mutable collision; the base grid contains only ground classes and the
 *  bridge decks that add walkability over water. */
export function buildScriptLandscapeTerrain(map: TerrainMapFile, ir: ContentIr): TerrainMap {
  return {
    ...buildCollisionTerrain(map, ir, { objectBlocks: 'bridgeDecks' }),
    landscapes: scriptLandscapesOf(map.objects, ir),
  };
}

/** The map's landscape placements with their types, which own the objects' collision. */
function scriptLandscapesOf(
  objects: TerrainMapFile['objects'],
  ir: ContentIr,
): NonNullable<TerrainMap['landscapes']> {
  const types = scriptLandscapeTypes(ir);
  const typeById = new Map(types.map((type) => [type.typeId, type]));
  const idByName = new Map(
    (ir.landscapeGfx ?? []).flatMap((g) =>
      g.editName === undefined ? [] : [[g.editName, g.index] as const],
    ),
  );
  const placements = new LandscapePlacements(Math.floor(objects.placements.length / PLACEMENT_STRIDE));
  forEachPlacement(objects.placements, (hx, hy, dictionaryId, id) => {
    const name = objects.types[dictionaryId];
    const typeId = name === undefined ? undefined : idByName.get(name);
    if (typeId === undefined) return;
    const type = typeById.get(typeId);
    const resourceBacked =
      type?.resource !== undefined ||
      type?.bush !== undefined ||
      type?.chest !== undefined ||
      type?.good !== undefined ||
      type?.wall !== undefined;
    placements.push(id, typeId, hx, hy, objects.levels?.[id] ?? 1, resourceBacked);
  });
  return { types, placements };
}

/**
 * `previous`, the terrain {@link buildScriptLandscapeTerrain} made of a map whose ground, lattice and
 * roughness differ from `map`'s only on the nodes of `changed`, made again for `map`: equal to that
 * function's, its objects' placements taken over unless `objectsChanged`. Null where the objects changed
 * on a map that holds or held a bridge: a deck stamps the base grid, so that one is built whole.
 */
export function patchedScriptLandscapeTerrain(
  previous: TerrainMap,
  map: TerrainMapFile,
  ir: ContentIr,
  changed: NodeBox | null,
  objectsChanged: boolean,
): TerrainMap | null {
  if (objectsChanged && (previous.noRoadsOrWalls !== undefined || listsBridge(map.objects, ir))) return null;
  const terrain = patchedCollisionTerrain(previous, map, ir, changed);
  if (objectsChanged) return { ...terrain, landscapes: scriptLandscapesOf(map.objects, ir) };
  return previous.landscapes === undefined ? terrain : { ...terrain, landscapes: previous.landscapes };
}
