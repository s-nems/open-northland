import { type ContentSet, defaultLook } from '@open-northland/data';
import { diag } from '@open-northland/platform/log';
import type {
  BuildingBobRef,
  BuildingLandscapeOverlayRef,
  BuildingOverlayRef,
  ConstructionLayerRef,
  LookArt,
  LookStageArt,
} from '@open-northland/render';
import { buildingLevelForType, systems } from '@open-northland/sim';
import { bmdAtlasBase } from '../ir/joins.js';
import type { BuildingBobRow, BuildingOverlayRow, ConstructionLayerRow, ContentIr } from '../ir/rows.js';
import { DEFAULT_BUILDING_FAMILY } from './families.js';
import { landscapeOverlayRefs } from './landscape-overlays.js';

/** The source's overlay-state discriminators (`GfxOverlay <sizeIdx> 4 <state> …`). */
const OVERLAY_STATE_IDLE = 0;
const OVERLAY_STATE_WORKING = 1;

/** The `[GfxHouse]` record a look draws from, and where its stages sit in its type's upgrade chain. */
export interface LookSource {
  readonly typeId: number;
  readonly record: { readonly tribeId: number; readonly editName: string };
  /** The record level each stage draws, ascending. */
  readonly stageLevels: readonly number[];
  /** The `Building.level` of the first stage: the type's rung in its upgrade chain. */
  readonly level: number;
  /** The next tier of the type's upgrade chain, whose body the record's upgrade rows hold. */
  readonly nextType?: number;
  /** The look a house of this look stands as at each tier above its type. */
  readonly upgrades?: Readonly<Record<number, number>>;
}

/**
 * The record each look of `content` draws from, by look row: the look's own where the IR has rows for it,
 * else the record of the IR's default look of the same `(set, typeId)` pair, which a content set built
 * without house art (the sandbox) draws with.
 */
export function lookSources(content: ContentSet, ir: ContentIr | null): readonly (LookSource | undefined)[] {
  const drawn = new Set<string>();
  for (const row of ir?.buildingBobs ?? []) {
    if (row.editName !== undefined) drawn.add(recordKey(row.tribeId, row.editName, row.typeId));
  }
  const irPairs = new Map<string, NonNullable<ContentIr['buildingLooks']>[number][]>();
  for (const look of ir?.buildingLooks ?? []) {
    const key = `${look.set}\u0000${look.typeId}`;
    irPairs.set(key, [...(irPairs.get(key) ?? []), look]);
  }
  const upgradeTargetOf = new Map(content.buildings.map((type) => [type.typeId, type.upgradeTarget]));
  return content.buildingLooks.map((look, id) => {
    const own = drawn.has(recordKey(look.record.tribeId, look.record.editName, look.typeId));
    const art = own ? look : defaultLook(irPairs.get(`${look.set}\u0000${look.typeId}`) ?? []);
    if (art === undefined) return undefined;
    const nextType = upgradeTargetOf.get(look.typeId);
    const upgrades: Record<number, number> = {};
    for (let tier = nextType; tier !== undefined && !(tier in upgrades); tier = upgradeTargetOf.get(tier)) {
      const upgraded = systems.houseUpgradedLook(content, { look: id }, tier);
      if (upgraded === undefined) break;
      upgrades[tier] = upgraded;
    }
    return {
      typeId: look.typeId,
      record: art.record,
      stageLevels: art.stageLevels,
      level: buildingLevelForType(content, look.typeId),
      ...(nextType === undefined ? {} : { nextType }),
      ...(Object.keys(upgrades).length > 0 ? { upgrades } : {}),
    };
  });
}

function recordKey(tribeId: number, editName: string, typeId: number): string {
  return `${tribeId}\u0000${editName}\u0000${typeId}`;
}

/** The atlas page a row draws from, or null for the building kind's own layer, which it draws by bare
 *  bob id. */
export function pageOf(row: { readonly bmd: string; readonly paletteName: string }): string | null {
  const base = bmdAtlasBase(row.bmd);
  if (
    `${base}.bmd` === DEFAULT_BUILDING_FAMILY.bmdBasename &&
    row.paletteName === DEFAULT_BUILDING_FAMILY.paletteName
  )
    return null;
  return `${base}.${row.paletteName}`;
}

/** Rows split by `GfxPalette` skin, in the order the record first names each. */
function bySkin<T extends { readonly paletteName: string }>(rows: readonly T[]): T[][] {
  const skins = new Map<string, T[]>();
  for (const row of rows) {
    const skin = skins.get(row.paletteName);
    if (skin === undefined) skins.set(row.paletteName, [row]);
    else skin.push(row);
  }
  return [...skins.values()];
}

/** The rows of a skin at their lowest record level: the from-scratch stack or the overlays of the base
 *  build, never two levels' rows interleaved. */
function lowestLevel<T extends { readonly level: number }>(rows: readonly T[]): T[] {
  const lowest = rows.reduce((lo, row) => Math.min(lo, row.level), Number.POSITIVE_INFINITY);
  return rows.filter((row) => row.level === lowest);
}

/** A stack with a repeated line kept only where it last stands. The copy below draws the same opaque
 *  stage under it, so only its shadow showed, darkening the ground once more per copy. */
function withoutRepeats(rows: readonly ConstructionLayerRow[]): ConstructionLayerRow[] {
  const drawKey = (row: ConstructionLayerRow): string =>
    `${row.bobId} ${row.shadowBobId ?? ''} ${row.fromPct} ${row.toPct}`;
  const last = new Map(rows.map((row, index) => [drawKey(row), index]));
  return rows.filter((row, index) => last.get(drawKey(row)) === index);
}

/** The `[GfxHouse]` rows one look draws, before the pages they live on are known to be loaded. */
export interface LookRows {
  /** Per stage, the body row of each skin. */
  readonly stages: readonly (readonly BuildingBobRow[])[];
  readonly landscapeOverlays: readonly (readonly BuildingLandscapeOverlayRef[])[];
  /** Per skin, the from-scratch construction stack in stacking order. */
  readonly construction: readonly (readonly ConstructionLayerRow[])[];
  /** Per skin, the upgrade rows holding the next tier's body. */
  readonly upgrade: readonly (readonly ConstructionLayerRow[])[];
  /** Per skin, the base build's overlay rows. */
  readonly overlays: readonly (readonly BuildingOverlayRow[])[];
}

/** The rows of `source`'s record, each lane reduced as the renderer draws it. */
export function lookRows(ir: ContentIr | null, source: LookSource): LookRows {
  const { tribeId, editName } = source.record;
  const ofRecord = <T extends { tribeId: number; typeId: number; editName?: string | undefined }>(
    rows: readonly T[] | undefined,
  ): T[] =>
    (rows ?? []).filter(
      (row) => row.tribeId === tribeId && row.typeId === source.typeId && row.editName === editName,
    );
  const bodies = ofRecord(ir?.buildingBobs);
  const layers = ofRecord(ir?.constructionLayers);
  const stack = (rows: readonly ConstructionLayerRow[]) =>
    bySkin(rows).map((skin) => withoutRepeats(lowestLevel(skin).sort((a, b) => a.stackIdx - b.stackIdx)));
  const overlayRefs = landscapeOverlayRefs(ir, tribeId, editName)[source.typeId] ?? {};
  return {
    stages: source.stageLevels.map((level) =>
      // One body per skin: a record lists one row per level and palette.
      bySkin(bodies.filter((row) => row.level === level)).flatMap((skin) => skin.slice(0, 1)),
    ),
    landscapeOverlays: source.stageLevels.map((level) => overlayRefs[level] ?? []),
    construction: stack(layers.filter((row) => !row.upgrade)),
    upgrade: stack(layers.filter((row) => row.upgrade)),
    overlays: bySkin(ofRecord(ir?.buildingOverlays)).map(lowestLevel),
  };
}

/** Every atlas page `rows` draw from, the building kind's own layer aside. */
export function lookPages(rows: LookRows): Set<string> {
  const pages = new Set<string>();
  const add = (row: { readonly bmd: string; readonly paletteName: string }): void => {
    const page = pageOf(row);
    if (page !== null) pages.add(page);
  };
  for (const stage of rows.stages) stage.forEach(add);
  for (const lane of [rows.construction, rows.upgrade, rows.overlays])
    for (const skin of lane) skin.forEach(add);
  for (const stage of rows.landscapeOverlays) for (const overlay of stage) pages.add(overlay.layer);
  return pages;
}

/** A row's ref where its page is loaded; undefined where it is not, which the renderer would otherwise
 *  draw from the kind's layer as a stranger's frame id. */
function bobRef(
  row: { readonly bmd: string; readonly paletteName: string },
  bob: number,
  loaded: ReadonlySet<string>,
): BuildingBobRef | undefined {
  const page = pageOf(row);
  if (page === null) return bob;
  return loaded.has(page) ? { layer: page, bob } : undefined;
}

/** A construction stack drawn whole, or not at all where one of its pages is missing. */
function stackRefs(
  rows: readonly ConstructionLayerRow[],
  loaded: ReadonlySet<string>,
): ConstructionLayerRef[] | undefined {
  const refs: ConstructionLayerRef[] = [];
  for (const row of rows) {
    const ref = bobRef(row, row.bobId, loaded);
    if (ref === undefined) return undefined;
    const window = { fromPct: row.fromPct, toPct: row.toPct };
    const shadow = row.shadowBobId === undefined ? {} : { shadowBob: row.shadowBobId };
    refs.push(
      typeof ref === 'number'
        ? { bob: ref, ...shadow, ...window }
        : { layer: ref.layer, bob: ref.bob, ...shadow, ...window },
    );
  }
  return refs.length > 0 ? refs : undefined;
}

function overlayRef(
  rows: readonly BuildingOverlayRow[],
  typeId: number,
  loaded: ReadonlySet<string>,
): BuildingOverlayRef | undefined {
  const idleRow = rows.find((row) => row.state === OVERLAY_STATE_IDLE);
  const workingRow = rows.find((row) => row.state === OVERLAY_STATE_WORKING);
  const anchor = idleRow ?? workingRow;
  if (anchor === undefined) return undefined;
  // Named limitation: the row's x/y draw offset is not carried into the binding. Every pinned viking
  // overlay row is `0 0`, so a mod row with a real offset would draw misplaced.
  if (anchor.x !== 0 || anchor.y !== 0) {
    diag.warn(
      'content',
      `building overlay type ${typeId}: nonzero offset ${anchor.x},${anchor.y} ignored (not implemented)`,
    );
  }
  const page = pageOf(anchor);
  if (page !== null && !loaded.has(page)) return undefined;
  const idle = idleRow?.frames[0];
  const working = workingRow !== undefined && workingRow.frames.length > 0 ? workingRow : undefined;
  if (idle === undefined && working === undefined) return undefined;
  return {
    ...(page !== null ? { layer: page } : {}),
    ...(idle !== undefined ? { idle } : {}),
    ...(working !== undefined ? { working: working.frames, ticksPerFrame: working.step } : {}),
  };
}

const defined = <T>(value: T | undefined): value is T => value !== undefined;

/** How `source` draws over the pages in `loaded`; a skin whose page is missing is left out of its lane. */
export function bindLookArt(rows: LookRows, source: LookSource, loaded: ReadonlySet<string>): LookArt {
  const stages: LookStageArt[] = rows.stages.map((skins, stage) => {
    const landscapeOverlays = rows.landscapeOverlays[stage] ?? [];
    return {
      bodies: skins.map((row) => bobRef(row, row.bobId, loaded)).filter(defined),
      ...(landscapeOverlays.length > 0 ? { landscapeOverlays } : {}),
    };
  });
  const construction = rows.construction.map((skin) => stackRefs(skin, loaded)).filter(defined);
  const upgrade = rows.upgrade.map((skin) => stackRefs(skin, loaded)).filter(defined);
  const overlay = rows.overlays.map((skin) => overlayRef(skin, source.typeId, loaded)).filter(defined);
  return {
    level: source.level,
    tribe: source.record.tribeId,
    stages,
    ...(construction.length > 0 ? { construction } : {}),
    ...(upgrade.length > 0 && source.nextType !== undefined
      ? { upgrade: { typeId: source.nextType, skins: upgrade } }
      : {}),
    ...(overlay.length > 0 ? { overlay } : {}),
    ...(source.upgrades === undefined ? {} : { upgrades: source.upgrades }),
  };
}
