import { packBobAtlas } from '@open-northland/formats/atlas/index';
import { decodeBmd } from '@open-northland/formats/bmd/index';
import { errorMessage } from '../../errors.js';
import { reportMissing } from '../../report.js';
import { DATA_BOBS_DIR, type SourceRoots } from '../../roots.js';
import { type BobAtlasCatalog, emitIndexedAndPreviewAtlas, writeJsonFile } from '../content-tree.js';
import { identityPalette, writeLutPng } from '../palette-lut.js';
import { readShippedSourceFile } from '../source-files.js';
import { buildGoodIcons, GOODS_ATLAS_STEM, type GoodIcon, loadGoods } from './icons.js';
import { loadGoodsPalette, loadPaletteAliases } from './palettes.js';

export type { GoodIcon } from './icons.js';
export { resolveGoodIcons } from './icons.js';

/**
 * Goods-icon extraction. A good's icon is its on-map pile graphic: the engine shares one monochrome bob
 * sheet and recolours it per good through a `goods_*`/landscape palette, so a good maps to a (frame,
 * palette) pair rather than a pre-rendered bitmap. Taking the state-1 pile frame as the storehouse icon is
 * observed from the original 1024×768 storehouse, not an extracted lookup.
 */

/** The shared good-pile bob sheet (155 bobs, up to 5 growth states per good). */
const GOODS_BMD = `${DATA_BOBS_DIR}/ls_goods.bmd`;

/** `loadLayer` stem of the emitted recolourable indexed goods atlas. */
const GOODS_INDEXED_STEM = `${GOODS_ATLAS_STEM}.indexed`;
/** Stem of the emitted `256 × N` goods palette LUT PNG under `/bobs/`. */
const GOODS_PALETTE_LUT_STEM = 'goods-palettes-lut';
/** The `content/goods/` subtree, served at `/goods/`. */
const GOODS_CONTENT_DIR = 'goods';
/** The palette the RGBA preview atlas is coloured through; any real goods palette works. */
const PREVIEW_PALETTE = 'goods_wood';
/** The neutral palette the app's iconless-good fallback recolours through, pinned into the LUT so its row
 *  exists even when no bound good references it. */
const GENERIC_ICON_PALETTE = 'goods01';
/** Engine-synthesized icy-blue palette for `amulet_frost`, recolouring the shared amulet bob frame. */
const FROST_AMULET_PALETTE = 'goods_amulet_frost';
const FROST_AMULET_SOURCE_PALETTE = 'goods_iron';

/** The emitted `goods/manifest.json`. */
export interface GoodsManifest {
  readonly indexedStem: string;
  readonly previewStem: string;
  readonly paletteLutStem: string;
  /** Palette LUT row order (row index = array index) - the app maps a {@link GoodIcon.palette} to its row. */
  readonly palettes: string[];
  /** good string id → its icon binding. */
  readonly icons: Record<string, GoodIcon>;
}

export interface GoodsStageSummary {
  readonly frames: number;
  readonly palettes: number;
  readonly icons: number;
}

/**
 * Decode `ls_goods.bmd` into an indexed + preview atlas, stack the referenced recolor palettes into a LUT,
 * build the good→icon bindings, and write them under `outDir`.
 */
export async function convertGoodsStage(
  roots: SourceRoots,
  outDir: string,
  bobAtlases: BobAtlasCatalog,
): Promise<GoodsStageSummary> {
  let icons: Record<string, GoodIcon>;
  try {
    icons = await buildGoodIcons(roots, await loadGoods(roots));
  } catch (err) {
    reportMissing('goods', 'good icons', `good tables unreadable: ${errorMessage(err)}`);
    icons = {};
  }

  const amuletBase = icons.amulet_defense ?? icons.amulet_strength;
  if (icons.amulet_frost === undefined && amuletBase !== undefined) {
    icons = { ...icons, amulet_frost: { ...amuletBase, palette: FROST_AMULET_PALETTE } };
  }

  const paletteAliases = await loadPaletteAliases(roots);

  // Sorted so the LUT row order is stable across runs.
  const paletteNames = [
    ...new Set([...Object.values(icons).map((i) => i.palette), PREVIEW_PALETTE, GENERIC_ICON_PALETTE]),
  ].sort();
  const paletteByName = new Map<string, Uint8Array>();
  const ordered: Uint8Array[] = [];
  for (const name of paletteNames) {
    let palette =
      name === FROST_AMULET_PALETTE
        ? frostAmuletPalette(
            (await loadGoodsPalette(roots, FROST_AMULET_SOURCE_PALETTE, paletteAliases)) ?? identityPalette(),
          )
        : await loadGoodsPalette(roots, name, paletteAliases);
    if (palette === undefined) {
      reportMissing('goods', `palette "${name}"`, 'unavailable; the goods draw on a neutral row');
      palette = identityPalette();
    }
    paletteByName.set(name, palette);
    ordered.push(palette);
  }

  let frames = 0;
  try {
    const bmd = decodeBmd(await readShippedSourceFile(roots, GOODS_BMD));
    const emitted = await emitIndexedAndPreviewAtlas(
      bobAtlases,
      GOODS_ATLAS_STEM,
      bmd,
      PREVIEW_PALETTE,
      paletteByName.get(PREVIEW_PALETTE) ?? identityPalette(),
    );
    const frostPalette = paletteByName.get(FROST_AMULET_PALETTE);
    if (frostPalette !== undefined) {
      await bobAtlases.writeAtlas(
        `${GOODS_ATLAS_STEM}.${FROST_AMULET_PALETTE}`,
        packBobAtlas(bmd, frostPalette),
      );
    }
    frames = emitted.frames;
  } catch (err) {
    reportMissing('goods', 'atlas', `${GOODS_BMD} unreadable: ${errorMessage(err)}`);
  }

  await writeLutPng(outDir, GOODS_PALETTE_LUT_STEM, ordered);

  const manifest: GoodsManifest = {
    indexedStem: GOODS_INDEXED_STEM,
    previewStem: `${GOODS_ATLAS_STEM}.${PREVIEW_PALETTE}`,
    paletteLutStem: GOODS_PALETTE_LUT_STEM,
    palettes: paletteNames,
    icons,
  };
  await writeJsonFile(outDir, `${GOODS_CONTENT_DIR}/manifest.json`, manifest);

  return { frames, palettes: paletteNames.length, icons: Object.keys(icons).length };
}

/** Recolour a 768-byte RGB palette into a glacial blue-cyan ramp preserving its luminance curve. */
function frostAmuletPalette(source: Uint8Array): Uint8Array {
  const out = new Uint8Array(source.length);
  for (let i = 0; i + 2 < source.length; i += 3) {
    const r = source[i] ?? 0;
    const g = source[i + 1] ?? 0;
    const b = source[i + 2] ?? 0;
    const l = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
    if (l <= 0.5) {
      const t = l * 2;
      out[i] = Math.round(16 + (74 - 16) * t);
      out[i + 1] = Math.round(46 + (188 - 46) * t);
      out[i + 2] = Math.round(96 + (245 - 96) * t);
    } else {
      const t = (l - 0.5) * 2;
      out[i] = Math.round(74 + (236 - 74) * t);
      out[i + 1] = Math.round(188 + (250 - 188) * t);
      out[i + 2] = Math.round(245 + (255 - 245) * t);
    }
  }
  return out;
}
