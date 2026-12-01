import {
  cifLinesToSections,
  extractGoods,
  extractLandscapeGfx,
  iniBytesToSections,
} from '@open-northland/formats/ini';
import { readCifSourceLines, readSourceFile, resolveSourceFile, type SourceRoots } from '../../roots.js';

/** The plaintext good table (good `name`/`type`/`landscapetype`). */
const GOODTYPES_INI = 'Data/logic/goodtypes.ini';
/** The `[GfxLandscape]` object table that binds `ls_goods.bmd` frames to goods by `logicType`. */
const LANDSCAPES_CIF = 'Data/engine2d/inis/landscapes/landscapes.cif';

/** `loadLayer` stem of the recolourable indexed goods atlas (its `bobs/atlases.json` entry and the sheet it names). */
export const GOODS_ATLAS_STEM = 'ls_goods';

/** The `editGroups` membership marking a `[GfxLandscape]` record as a good's on-map pile graphic. */
const GOOD_PILE_GROUP = 'good piles all';
/**
 * The broader `editGroups` membership marking any good's `ls_goods` graphic, the fallback icon source for a
 * good with no `good piles all` record. Potions, amulets and fruit carry only this record, so keying on it
 * recovers their real bottle/ring/fruit graphic instead of the neutral fallback.
 */
const GOOD_ITEM_GROUP = 'goods all';
/** The pile growth state whose frame the storehouse row uses as the compact good icon (smallest unit). */
const ICON_PILE_STATE = 1;

/** One good's icon binding: an `ls_goods` frame + the recolor palette (a goods-LUT row) it draws through. */
export interface GoodIcon {
  /** `ls_goods` atlas frame index (bob id) - the good's state-1 pile graphic (the compact store icon). */
  readonly frame: number;
  /** The recolor palette name (a goods-LUT `palettes` row). */
  readonly palette: string;
  /**
   * The pile's growth-state bobs ordered fewest→most units, indexed by the on-map heap's fill amount so the
   * pile grows with its contents. `frame` is `fillFrames[0]`.
   */
  readonly fillFrames: readonly number[];
}

/** The good fields the icon join reads (a structural subset of the extractor's `GoodType`). */
export interface GoodLike {
  readonly id: string;
  readonly landscapeType?: number | undefined;
}
/** The `[GfxLandscape]` fields the icon join reads (a structural subset of `LandscapeGfx`). */
interface PileGfxLike {
  readonly logicType: number;
  readonly editGroups: readonly string[];
  readonly bmd?: string | undefined;
  readonly paletteName?: string | undefined;
  readonly frames: readonly { readonly state: number; readonly bobIds: readonly number[] }[];
}

/**
 * Join goods onto the `[GfxLandscape]` good-pile records to produce, per good string id, its state-1 pile
 * frame + recolor palette. A good whose record is missing, palette-less, or frame-less gets no icon.
 */
export function resolveGoodIcons(
  goods: readonly GoodLike[],
  landscapeGfx: readonly PileGfxLike[],
): Record<string, GoodIcon> {
  // `ls_goods` records indexed by `logicType` (the good's `landscapeType`). First-wins is deterministic:
  // `extractLandscapeGfx` preserves file order and a landscape type has one canonical record per group.
  const pileByLogic = new Map<number, PileGfxLike>();
  const itemByLogic = new Map<number, PileGfxLike>();
  for (const rec of landscapeGfx) {
    if (!rec.bmd?.toLowerCase().includes(GOODS_ATLAS_STEM)) continue;
    if (rec.editGroups.includes(GOOD_PILE_GROUP) && !pileByLogic.has(rec.logicType)) {
      pileByLogic.set(rec.logicType, rec);
    }
    if (rec.editGroups.includes(GOOD_ITEM_GROUP) && !itemByLogic.has(rec.logicType)) {
      itemByLogic.set(rec.logicType, rec);
    }
  }

  const icons: Record<string, GoodIcon> = {};
  for (const good of goods) {
    if (good.landscapeType === undefined) continue;
    const rec = pileByLogic.get(good.landscapeType) ?? itemByLogic.get(good.landscapeType);
    if (rec === undefined || rec.paletteName === undefined) continue;
    const stateFrame =
      rec.frames.find((f) => f.state === ICON_PILE_STATE) ??
      [...rec.frames].sort((a, b) => a.state - b.state)[0];
    const bobId = stateFrame?.bobIds[0];
    if (bobId === undefined) continue;
    const fillFrames = [...rec.frames]
      .filter((f) => f.bobIds[0] !== undefined)
      .sort((a, b) => a.state - b.state)
      .map((f) => f.bobIds[0] as number);
    icons[good.id] = { frame: bobId, palette: rec.paletteName, fillFrames };
  }
  return icons;
}

/** Read `landscapes.cif` and resolve `goods`' icon bindings against it ({@link resolveGoodIcons}). */
export async function buildGoodIcons(
  roots: SourceRoots,
  goods: readonly GoodLike[],
): Promise<Record<string, GoodIcon>> {
  const sections = cifLinesToSections(
    await readCifSourceLines(roots, await sourcePath(roots, LANDSCAPES_CIF)),
  );
  const landscapeGfx = extractLandscapeGfx(sections, {
    file: LANDSCAPES_CIF,
    layer: 'base',
  });
  return resolveGoodIcons(goods, landscapeGfx);
}

/** Parse `goodtypes.ini` into the goods list (the id/landscapeType the icon join keys off). */
export async function loadGoods(roots: SourceRoots): Promise<readonly GoodLike[]> {
  const sections = iniBytesToSections(await readSourceFile(roots, await sourcePath(roots, GOODTYPES_INI)));
  return extractGoods(sections, { file: GOODTYPES_INI, layer: 'base' });
}

/** The on-disk path of the table `rel`; throws when the pack lacks it. */
async function sourcePath(roots: SourceRoots, rel: string): Promise<string> {
  const path = await resolveSourceFile(roots, rel);
  if (path === undefined) throw new Error(`${rel} not found under ${roots.data}`);
  return path;
}
