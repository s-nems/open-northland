import type { SpriteLayer } from '@open-northland/render';
import { craftFxAtlasStems, resolveCraftFxRefs } from '../building-gfx/index.js';
import { PLAYER_COLOR_COUNT } from '../catalog/roster.js';
import { FISH_ATLAS } from '../fish-gfx.js';
import { loadGoodsIconManifest } from '../goods-gfx.js';
import { GUIDEPOST_ATLAS_BAKED, guidepostPlayerAtlas } from '../guidepost-gfx.js';
import { HOLY_FIRE_EFFECT_NAME } from '../ir/joins.js';
import { loadLayer, MissingAtlasError } from '../ir/load.js';
import type { ContentIr } from '../ir/rows.js';
import { resolveFamilyEffects } from '../object-gfx/family-effects.js';
import { resolveFootfall } from '../object-gfx/footfall.js';
import { munitionAtlasStems, resolveMunitionRefs } from '../object-gfx/munitions.js';
import { palisadeAtlasStems, resolvePalisadeGfxRefs } from '../object-gfx/palisades.js';
import { loadSnowballLayer, SNOWBALL_LAYER } from '../object-gfx/snowball.js';
import {
  berryBushAtlasStems,
  chestAtlasStems,
  gatheringAtlasStems,
  resolveBerryBushRefs,
  resolveChestRefs,
  resolveGatheringRefs,
  resolveStumpRef,
} from '../resource-gfx/index.js';
import type { GoodRef } from '../settler-gfx/index.js';

/**
 * Load the gathering-economy family atlases named by the resolved gathering refs. Each loads best-effort: a
 * {@link MissingAtlasError} just drops that family, and its goods fall back to the yew node or placeholder
 * heap. The returned `loaded` set is what lets a reducer emit a layer only for a family the GPU can draw.
 */
async function loadFamilies(
  stems: ReadonlySet<string>,
  shadowStems: ReadonlyMap<string, string>,
): Promise<{ families: Record<string, SpriteLayer>; loaded: Set<string> }> {
  const families: Record<string, SpriteLayer> = {};
  const loaded = new Set<string>();
  await Promise.all(
    [...stems].map(async (stem) => {
      try {
        families[stem] = await loadLayer(stem, shadowStems.get(stem));
        loaded.add(stem);
      } catch (err) {
        if (!(err instanceof MissingAtlasError)) throw err; // a real decode bug still surfaces
      }
    }),
  );
  return { families, loaded };
}

/** What every world draws beside its goods, whatever its map fields: the refs and the family atlases they
 *  name. */
export function sharedFamilies(ir: ContentIr | null) {
  const stumpRef = resolveStumpRef(ir);
  const berryBushRefs = resolveBerryBushRefs(ir);
  const chestRefs = resolveChestRefs(ir);
  // The effects the in-house programs stage (`ls_smoke` fire and smoke) load as families too.
  const craftFxRefs = resolveCraftFxRefs(ir, [HOLY_FIRE_EFFECT_NAME]);
  // The shots in flight, their trails and landing smoke (`ls_smoke`, `test_arrow` under their palettes).
  const munitionRefs = resolveMunitionRefs(ir);
  const familyEffects = resolveFamilyEffects(ir);
  const footfall = resolveFootfall(ir);
  const palisadeRefs = resolvePalisadeGfxRefs(ir);
  const effects = [...Object.values(familyEffects), ...Object.values(footfall)];
  const stems: ReadonlySet<string> = new Set([
    ...(stumpRef === undefined ? [] : [stumpRef.stem]),
    ...berryBushAtlasStems(berryBushRefs),
    ...chestAtlasStems(chestRefs),
    ...craftFxAtlasStems(craftFxRefs),
    ...munitionAtlasStems(munitionRefs),
    ...palisadeAtlasStems(palisadeRefs),
    ...effects.flatMap((ref) => (ref === undefined ? [] : [ref.layer])),
    FISH_ATLAS,
    // The signpost families ride the same contract: every per-player bake plus the single-colour fallback.
    GUIDEPOST_ATLAS_BAKED,
    ...Array.from({ length: PLAYER_COLOR_COUNT }, (_, player) => guidepostPlayerAtlas(player)),
  ]);
  return {
    refs: {
      stumpRef,
      berryBushRefs,
      chestRefs,
      craftFxRefs,
      munitionRefs,
      familyEffects,
      footfall,
      palisadeRefs,
    },
    stems,
  };
}

/** The refs and the loaded family atlases of the gathering economy, the effects and the signposts. */
export async function loadWorldFamilies(
  ir: ContentIr | null,
  goods: readonly GoodRef[],
  shadowStems: ReadonlyMap<string, string>,
) {
  const shared = sharedFamilies(ir);
  // Gathering economy: the per-good bindings are built against exactly the families that loaded, the same
  // load-then-drop-unloaded contract the building families use. The default yew node stays the
  // `kindLayers.resource` layer, so it is excluded from the loaded families.
  const gatheringRefs = resolveGatheringRefs(goods, ir, await loadGoodsIconManifest());
  const stems = new Set([...gatheringAtlasStems(gatheringRefs), ...shared.stems]);
  // The snowball layer is a one-frame crop of the original snowball sheet, not a served stem.
  const snowballLayer = stems.delete(SNOWBALL_LAYER) ? await loadSnowballLayer() : undefined;
  const families = await loadFamilies(stems, shadowStems);
  if (snowballLayer !== undefined) {
    families.families[SNOWBALL_LAYER] = snowballLayer;
    families.loaded.add(SNOWBALL_LAYER);
  }
  return { ...shared.refs, gatheringRefs, ...families };
}
