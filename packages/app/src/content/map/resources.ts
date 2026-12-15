import {
  CHEST_KINDS,
  CHEST_LANDSCAPE_SLUG,
  type ChestKind,
  harvestObjectsByEditName,
  type TerrainObjects,
} from '@open-northland/data';
import type { components } from '@open-northland/sim';
import type { ContentIr } from '../ir/rows.js';
import { forEachPlacementOf, type PlacementLists, placementListOnce } from './placements.js';

/**
 * The decoded-map → sim resource join: which placed landscape objects are harvestable
 * (`harvestObjectsByEditName`), and the good each yields. The pipeline's `goodId` string bridges the
 * IR's original good numbering and the app's hand-authored one.
 */

/** What one harvestable object `EditName` resolves to: the good it yields and its own harvest-stage
 *  `[GfxLandscape]` record index (the species variant, not the good's representative). */
export interface HarvestObjectRef {
  readonly goodId: string;
  readonly gfxIndex: number;
  /** The record's authored frame-list count, the denominator a placement's `objects.levels` entry is read
   *  against, not the record's valency ceiling: `LogicMaximumValency` can be larger, so a level above this
   *  count reads as out of range. 0 when the record authors no frames. */
  readonly states: number;
  /** The record's `LogicMaximumValency`: how many units a placement of it holds, which sizes a spawned
   *  mineral deposit. Absent on an older `ir.json`, and the spawn falls back to the catalog constant. */
  readonly maxValency?: number;
}

/**
 * Map each placed landscape-object `EditName` to the `goodId` it yields and its own `[GfxLandscape]`
 * record index, from the IR gathering pipeline's harvest stage. Degrades to an empty map when either lane
 * is missing. The `gfxIndex` rides the spawn onto `Resource.gfxIndex`, an opaque render-variant tag that
 * keeps a pool-drawn node on its exact original graphic.
 */
export function harvestGoodByObjectName(ir: ContentIr): ReadonlyMap<string, HarvestObjectRef> {
  const out = new Map<string, HarvestObjectRef>();
  for (const [name, { goodId, record }] of harvestObjectsByEditName(
    ir.landscapeGfx ?? [],
    ir.gatheringPipeline ?? [],
  )) {
    out.set(name, {
      goodId,
      gfxIndex: record.index,
      states: (record.frames ?? []).length,
      // A 0 capacity would size an empty deposit, so it reads as absent and the spawn falls back.
      ...(record.maxValency !== undefined && record.maxValency > 0 ? { maxValency: record.maxValency } : {}),
    });
  }
  return out;
}

/** One harvestable node a decoded map defines, anchored at half-cell `(hx, hy)`: the `map.objects` lattice
 *  is the sim's 2W×2H node grid verbatim. `placement` is its ordinal in `objects.placements`. */
export interface MapResourceSpawn {
  readonly goodId: string;
  readonly gfxIndex: number;
  readonly hx: number;
  readonly hy: number;
  readonly placement: number;
  /**
   * The placement's authored growth state: its 1-based `objects.levels` (`lmlv`) entry and the record's
   * state count it counts up to (`level === states` is full-grown). Absent for a map with no `levels`
   * lane and for an out-of-range entry.
   */
  readonly growth?: { readonly level: number; readonly states: number };
  /** The units a full placement of the source record holds. */
  readonly maxValency?: number;
  /** True when the map marks this deposit as inexhaustible. */
  readonly infinite?: true;
}

/** A placed growing field's valency is its current stage, not a stored good amount. */
export interface MapFieldSpawn {
  readonly goodId: string;
  readonly gfxIndex: number;
  readonly hx: number;
  readonly hy: number;
  readonly stage: number;
  readonly placement: number;
}

const fieldSpawns: PlacementLists<readonly MapFieldSpawn[]> = new WeakMap();

export function mapFieldSpawns(
  objects: TerrainObjects,
  ir: ContentIr,
  farmedGoodIds: ReadonlySet<string>,
): readonly MapFieldSpawn[] {
  return placementListOnce(fieldSpawns, objects, ir, [...farmedGoodIds].join(), () =>
    readFieldSpawns(objects, ir, farmedGoodIds),
  );
}

function readFieldSpawns(
  objects: TerrainObjects,
  ir: ContentIr,
  farmedGoodIds: ReadonlySet<string>,
): MapFieldSpawn[] {
  const byIndex = new Map((ir.landscapeGfx ?? []).map((row) => [row.index, row]));
  const byName = new Map<string, { goodId: string; gfxIndex: number; stages: number }>();
  for (const good of ir.gatheringPipeline ?? []) {
    if (!farmedGoodIds.has(good.goodId)) continue;
    for (const index of good.harvest?.gfxIndices ?? []) {
      const row = byIndex.get(index);
      if (row?.editName !== undefined && row.frames !== undefined) {
        byName.set(row.editName, { goodId: good.goodId, gfxIndex: index, stages: row.frames.length });
      }
    }
  }
  const out: MapFieldSpawn[] = [];
  forEachPlacementOf(
    objects,
    (name) => byName.get(name),
    (field, hx, hy, placement) => {
      const stage = objects.levels?.[placement];
      if (stage === undefined || stage < 1 || stage > field.stages) return;
      out.push({ goodId: field.goodId, gfxIndex: field.gfxIndex, hx, hy, stage, placement });
    },
  );
  return out;
}

const resourceSpawns: PlacementLists<readonly MapResourceSpawn[]> = new WeakMap();

/**
 * The harvestable resource nodes a decoded map's placed objects define, for every placement whose EditName
 * maps to a good with a real gatherer trade; a good without one stays decor rather than spawning an
 * unworkable node. Deterministic: one pass over `map.objects.placements` in its native row-major order, so
 * the caller mints entity ids in a fixed order.
 */
export function mapResourceSpawns(
  objects: TerrainObjects,
  ir: ContentIr,
  spawnableGoodIds: ReadonlySet<string>,
): readonly MapResourceSpawn[] {
  return placementListOnce(resourceSpawns, objects, ir, [...spawnableGoodIds].join(), () =>
    readResourceSpawns(objects, ir, spawnableGoodIds),
  );
}

function readResourceSpawns(
  objects: TerrainObjects,
  ir: ContentIr,
  spawnableGoodIds: ReadonlySet<string>,
): MapResourceSpawn[] {
  const goodByName = harvestGoodByObjectName(ir);
  const spawnable = (name: string): HarvestObjectRef | undefined => {
    const ref = goodByName.get(name);
    return ref !== undefined && spawnableGoodIds.has(ref.goodId) ? ref : undefined;
  };
  const out: MapResourceSpawn[] = [];
  forEachPlacementOf(objects, spawnable, (ref, hx, hy, placement) => {
    const level = objects.levels?.[placement];
    const growth =
      level !== undefined && level >= 1 && level <= ref.states ? { level, states: ref.states } : undefined;
    const infinite = objects.infinite?.[placement] === true;
    out.push({
      goodId: ref.goodId,
      gfxIndex: ref.gfxIndex,
      hx,
      hy,
      placement,
      ...(growth !== undefined ? { growth } : {}),
      ...(ref.maxValency !== undefined ? { maxValency: ref.maxValency } : {}),
      ...(infinite ? { infinite: true as const } : {}),
    });
  });
  return out;
}

/**
 * The `[GfxLandscape].logicType` of a fruited bush (`bush with fruits`, `landscapetypes.ini` type 11): the
 * source-pinned marker that a placed bush object currently holds fruit.
 */
export const BUSH_WITH_FRUITS_LOGIC_TYPE = 11;

/** Each berry bush stage's `[GfxLandscape].logicType`: `bush naked` 9, `bush flowering` 10 and `bush with
 *  fruits` 11 in `landscapetypes.ini`. The barren `bush` (type 8) never fruits and stays decor. */
const BUSH_LOGIC_TYPE_BY_STAGE: Readonly<Record<components.BerryBushStage, number>> = {
  bare: 9,
  flowering: 10,
  ripe: BUSH_WITH_FRUITS_LOGIC_TYPE,
};

/** The editName suffix a fruited bush's stage twins carry in place of its `fruits`. */
const BUSH_TWIN_SUFFIX = { bare: 'empty', flowering: 'flower' } as const;

/** The editName of fruited bush `fruitedName`'s `stage` twin: "bush 01 fruits" pairs with "bush 01 empty"
 *  and "bush 01 flower". */
export function bushTwinName(fruitedName: string, stage: keyof typeof BUSH_TWIN_SUFFIX): string {
  return fruitedName.replace(/fruits?$/i, BUSH_TWIN_SUFFIX[stage]);
}

/** A placed bush record's live form: the fruited record it draws from and the stage it stands at. */
export interface BerryBushRecord {
  readonly gfxIndex: number;
  readonly stage: components.BerryBushStage;
}

/**
 * Every berry bush record keyed by `EditName`: each fruited record, and its naked and flowering twins
 * pointing back at it, so a bush the map authors in any stage grows on. Degrades to empty on an older
 * `ir.json` with no `landscapeGfx`.
 */
export function berryBushRecordByName(ir: ContentIr): ReadonlyMap<string, BerryBushRecord> {
  const records = ir.landscapeGfx ?? [];
  const logicTypeByName = new Map<string, number>();
  for (const g of records) if (g.editName !== undefined) logicTypeByName.set(g.editName, g.logicType);
  const out = new Map<string, BerryBushRecord>();
  for (const g of records) {
    if (g.editName === undefined || g.logicType !== BUSH_WITH_FRUITS_LOGIC_TYPE) continue;
    out.set(g.editName, { gfxIndex: g.index, stage: 'ripe' });
    for (const stage of ['bare', 'flowering'] as const) {
      const twin = bushTwinName(g.editName, stage);
      if (logicTypeByName.get(twin) === BUSH_LOGIC_TYPE_BY_STAGE[stage])
        out.set(twin, { gfxIndex: g.index, stage });
    }
  }
  return out;
}

/** One berry bush a decoded map defines at half-cell `(hx, hy)`, plus the placement ordinal. */
export interface MapBerryBushSpawn extends BerryBushRecord {
  readonly hx: number;
  readonly hy: number;
  readonly placement: number;
}

const bushSpawns: PlacementLists<readonly MapBerryBushSpawn[]> = new WeakMap();

/**
 * The berry bushes a decoded map's placed objects define, in every stage. Deterministic: one pass over
 * `map.objects.placements` in native row-major order, so the caller mints entity ids in a fixed order.
 */
export function mapBerryBushSpawns(objects: TerrainObjects, ir: ContentIr): readonly MapBerryBushSpawn[] {
  return placementListOnce(bushSpawns, objects, ir, '', () => readBerryBushSpawns(objects, ir));
}

function readBerryBushSpawns(objects: TerrainObjects, ir: ContentIr): MapBerryBushSpawn[] {
  const byName = berryBushRecordByName(ir);
  const out: MapBerryBushSpawn[] = [];
  forEachPlacementOf(
    objects,
    (name) => byName.get(name),
    (record, hx, hy, placement) => out.push({ ...record, hx, hy, placement }),
  );
  return out;
}

/** The landscape tables a chest's records join through, as the IR and the content set both hold them. */
interface ChestTables {
  readonly landscape?: readonly { readonly typeId?: number | undefined; readonly id?: string | undefined }[];
  readonly landscapeGfx?: readonly { readonly index: number; readonly logicType: number }[];
}

/** The chest kind of each `[GfxLandscape].logicType`, through the landscape slugs the sim names the two
 *  chest kinds by. Degrades to empty on an `ir.json` without the landscape table. */
export function chestKindByLogicType(ir: Pick<ChestTables, 'landscape'>): ReadonlyMap<number, ChestKind> {
  const out = new Map<number, ChestKind>();
  for (const row of ir.landscape ?? []) {
    if (row.typeId === undefined) continue;
    for (const kind of CHEST_KINDS) {
      if (row.id === CHEST_LANDSCAPE_SLUG[kind]) out.set(row.typeId, kind);
    }
  }
  return out;
}

/** The `[GfxLandscape]` records a closed chest stands as, those of a chest's landscape type; an opened
 *  chest stands as its `... open` record, of another type. */
export function closedChestGraphics(content: ChestTables): ReadonlySet<number> {
  const kinds = chestKindByLogicType(content);
  return new Set((content.landscapeGfx ?? []).filter((g) => kinds.has(g.logicType)).map((g) => g.index));
}

/** One chest a decoded map defines: its record index and kind at half-cell `(hx, hy)`, the chest type its
 *  `objects.levels` (`lmlv`) entry authors, plus the placement ordinal. */
export interface MapChestSpawn {
  readonly kind: ChestKind;
  readonly gfxIndex: number;
  readonly hx: number;
  readonly hy: number;
  readonly contents: number;
  readonly placement: number;
}

/** Every chest `landscapeGfx` record keyed by `EditName`. Degrades to empty on an `ir.json` with none. */
function chestRecordByName(ir: ContentIr): ReadonlyMap<string, { kind: ChestKind; gfxIndex: number }> {
  const kindByLogicType = chestKindByLogicType(ir);
  const out = new Map<string, { kind: ChestKind; gfxIndex: number }>();
  for (const g of ir.landscapeGfx ?? []) {
    const kind = kindByLogicType.get(g.logicType);
    if (g.editName !== undefined && kind !== undefined) out.set(g.editName, { kind, gfxIndex: g.index });
  }
  return out;
}

const chestSpawns: PlacementLists<readonly MapChestSpawn[]> = new WeakMap();

/**
 * The closed chests a decoded map's placed objects define. A placement with no `levels` entry authors an
 * empty chest (type 0, which the contents table does not know). Deterministic: one pass over
 * `map.objects.placements` in native row-major order, so the caller mints entity ids in a fixed order.
 */
export function mapChestSpawns(objects: TerrainObjects, ir: ContentIr): readonly MapChestSpawn[] {
  return placementListOnce(chestSpawns, objects, ir, '', () => readChestSpawns(objects, ir));
}

function readChestSpawns(objects: TerrainObjects, ir: ContentIr): MapChestSpawn[] {
  const byName = chestRecordByName(ir);
  const out: MapChestSpawn[] = [];
  forEachPlacementOf(
    objects,
    (name) => byName.get(name),
    (record, hx, hy, placement) =>
      out.push({ ...record, hx, hy, contents: objects.levels?.[placement] ?? 0, placement }),
  );
  return out;
}

/**
 * The `goodId` each ground-goods object `EditName` lays down, through the good's `landscapeType` and the
 * `landscapeGfx` records of that logic type. Source basis: in the original a good on the ground is a
 * landscape object of the good's own `landscapetype`, the form the map editor places and a settler's
 * drop leaves. Goods naming the void type (livestock, vehicles, the chest) never lie on the ground and
 * are skipped, so every decor object of the void type stays decor. Degrades to empty on an older
 * `ir.json` without the goods' `landscapeType`.
 */
export function groundGoodByObjectName(ir: ContentIr): ReadonlyMap<string, string> {
  const voidTypes = new Set<number>();
  for (const row of ir.landscape ?? []) {
    if (row.typeId !== undefined && row.allowedOnEverything === true) voidTypes.add(row.typeId);
  }
  const goodByLogicType = new Map<number, string>();
  for (const good of ir.goods ?? []) {
    if (good.landscapeType === undefined || voidTypes.has(good.landscapeType)) continue;
    if (!goodByLogicType.has(good.landscapeType)) goodByLogicType.set(good.landscapeType, good.id);
  }
  const out = new Map<string, string>();
  for (const g of ir.landscapeGfx ?? []) {
    const goodId = goodByLogicType.get(g.logicType);
    if (g.editName !== undefined && goodId !== undefined) out.set(g.editName, goodId);
  }
  return out;
}

/** One ground heap a decoded map defines: the good and its unit count at half-cell `(hx, hy)`, plus the
 *  placement ordinal. */
export interface MapGroundGoodsSpawn {
  readonly goodId: string;
  readonly hx: number;
  readonly hy: number;
  /** The placement's `objects.levels` (`lmlv`) entry, the pile's unit count; a map without the lane lays
   *  single units. */
  readonly amount: number;
  readonly placement: number;
}

const groundGoodsSpawns: PlacementLists<readonly MapGroundGoodsSpawn[]> = new WeakMap();

/**
 * The ground heaps a decoded map's placed goods objects define. Deterministic: one pass over
 * `map.objects.placements` in native row-major order, so the caller mints entity ids in a fixed order.
 */
export function mapGroundGoodsSpawns(objects: TerrainObjects, ir: ContentIr): readonly MapGroundGoodsSpawn[] {
  return placementListOnce(groundGoodsSpawns, objects, ir, '', () => readGroundGoodsSpawns(objects, ir));
}

function readGroundGoodsSpawns(objects: TerrainObjects, ir: ContentIr): MapGroundGoodsSpawn[] {
  const byName = groundGoodByObjectName(ir);
  const out: MapGroundGoodsSpawn[] = [];
  forEachPlacementOf(
    objects,
    (name) => byName.get(name),
    (goodId, hx, hy, placement) =>
      out.push({ goodId, hx, hy, amount: objects.levels?.[placement] ?? 1, placement }),
  );
  return out;
}
