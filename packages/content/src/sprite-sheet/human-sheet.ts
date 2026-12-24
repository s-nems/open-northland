import {
  type CartDriveBinding,
  type PlayedJobOf,
  type SpriteLayer,
  type SpriteSheet,
  tribeMarkLookup,
} from '@open-northland/render';
import { Texture } from 'pixi.js';
import { loadAnimalCharacters } from '../animal-gfx/index.js';
import { loadBobAtlasSet } from '../bob-atlases.js';
import {
  BUILDING_SCALE,
  buildCraftFxBinding,
  chimneyLookup,
  craftFxAtlasStems,
  firingPostLookup,
  HOUSE_ATLAS,
  holyFireLookup,
  resolveCraftFxRefs,
  TREE_ATLAS,
  VIKING_TRIBE,
} from '../building-gfx/index.js';
import type { WorldTribes } from '../catalog/civilizations.js';
import { VEHICLE_HANDCART, VEHICLE_OXCART } from '../catalog/ids/vehicles.js';
import { JOB_CARRIER, JOB_TRADER } from '../catalog/jobs.js';
import { INDEXED_CHARACTER_PALETTE, PLAYER_COLOR_COUNT } from '../catalog/roster.js';
import { FISH_ATLAS, FISH_BOBS } from '../fish-gfx.js';
import { loadGoodsIconManifest } from '../goods-gfx.js';
import {
  GUIDEPOST_ATLAS_BAKED,
  GUIDEPOST_BOARD_BOBS,
  GUIDEPOST_POST_BOB,
  guidepostPlayerAtlas,
} from '../guidepost-gfx.js';
import {
  HOLY_FIRE_EFFECT_NAME,
  inHouseProgramLookup,
  sequencesFor,
  shadowStemsByAtlasStem,
} from '../ir/joins.js';
import { loadIr, loadLayer, MissingAtlasError } from '../ir/load.js';
import { playedJobLookup } from '../ir/played-jobs.js';
import { BODY_IMAGELIB, type ContentIr } from '../ir/rows.js';
import { nightLightLookup, vehicleLanternLookup } from '../night-lights.js';
import { loadedFamilyEffects, resolveFamilyEffects } from '../object-gfx/family-effects.js';
import { loadedFootfall, resolveFootfall } from '../object-gfx/footfall.js';
import {
  buildMunitionBinding,
  munitionAtlasStems,
  resolveMunitionRefs,
  shotShapeLookup,
} from '../object-gfx/munitions.js';
import { buildPalisadeBinding, palisadeAtlasStems, resolvePalisadeGfxRefs } from '../object-gfx/palisades.js';
import {
  berryBushAtlasStems,
  buildBerryBushBinding,
  buildChestBinding,
  buildResourceBinding,
  buildStockpileBinding,
  buildStumpBinding,
  buildTrunkBinding,
  chestAtlasStems,
  gatheringAtlasStems,
  resolveBerryBushRefs,
  resolveChestRefs,
  resolveGatheringRefs,
  resolveStumpRef,
} from '../resource-gfx/index.js';
import { buildHumanBindings, type GoodRef } from '../settler-gfx/index.js';
import { loadVehicleSheet } from '../vehicle-gfx/index.js';
import { loadBuildingSheet, type WorldLooks } from './buildings.js';
import { loadCharacters } from './characters.js';
import { humanPaletteLut, recolourRows } from './human-palettes.js';

// Assemble the real decoded SpriteSheet from the loaded atlases and binding reducers. Loads from the
// gitignored `content/` over the dev/shot vite server.

/** The decoded human body + head atlases (`test_human_00` palette) the sheet-global settler path draws. */
const HUMAN_BODY_ATLAS = 'cr_hum_body_00.test_human_00';
const HUMAN_HEAD_ATLAS = 'cr_hum_head_00.test_human_00';
/** The base layer of a sheet whose settlers all draw as characters: nothing reads it. */
const UNDRAWN_LAYER: SpriteLayer = {
  source: Texture.EMPTY.source,
  atlas: { width: 0, height: 0, frames: new Map() },
};

/**
 * Load the gathering-economy family atlases named by the resolved gathering refs. Each loads best-effort: a
 * {@link MissingAtlasError} just drops that family, and its goods fall back to the yew node or placeholder
 * heap. The returned `loaded` set is what lets a reducer emit a layer only for a family the GPU can draw.
 */
async function loadGatheringFamilies(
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

/**
 * The base body layer and head overlay. Only the sheet-global settler path, for a sheet without
 * characters, draws them, so a sheet with characters loads neither.
 */
export async function loadBaseHumanLayers(
  hasCharacters: boolean,
): Promise<{ readonly body: SpriteLayer; readonly head?: SpriteLayer }> {
  if (hasCharacters) return { body: UNDRAWN_LAYER };
  const [body, head] = await Promise.all([loadLayer(HUMAN_BODY_ATLAS), loadLayer(HUMAN_HEAD_ATLAS)]);
  return { body, head };
}

/**
 * Load the real human {@link SpriteSheet}: the body layer as the base sheet, the head layer as an overlay
 * drawn on top at the same bob id.
 */
export async function loadHumanSpriteSheet(
  goods: readonly GoodRef[] = [],
  /** The civilizations this world fields; each brings its own building and settler pages, so only the
   *  ones actually placed are loaded. */
  tribes: WorldTribes = [VIKING_TRIBE],
  /** Tribes that need settler looks only: the admin panel's spawnable monsters. */
  extraCharacterTribes: readonly number[] = [],
  /** The building looks the world draws; absent, every house draws the default body. */
  looks?: WorldLooks,
): Promise<SpriteSheet> {
  return (await loadGrowingHumanSpriteSheet(goods, tribes, extraCharacterTribes, looks)).sheet;
}

/** A sheet a world draws with: it folds each settler into the job he is played as, which his look,
 *  palette, arrow and in-house work key by. */
export type WorldSpriteSheet = SpriteSheet & { readonly playedJobOf: PlayedJobOf };

/** A sheet a people or a building look can join while it draws: a people placed after the map opened,
 *  a house a seat raises as a look whose art was not loaded, bring their art then. */
export interface GrowingSpriteSheet {
  readonly sheet: WorldSpriteSheet;
  /** Load `tribe`'s settler looks into {@link sheet}; resolves once they draw. */
  grow(tribe: number): Promise<void>;
  /** Load the art of the `looks` {@link sheet} does not draw yet; resolves once they draw. */
  growLooks(looks: Iterable<number>): Promise<void>;
}

/** The people and animals a sheet draws, with the palette table of the people. */
async function loadSheetCharacters(
  ir: ContentIr | null,
  goods: readonly GoodRef[],
  tribes: WorldTribes,
  extraCharacterTribes: readonly number[],
) {
  // With human palette data every human body loads as the one recolourable atlas, drawn through a palette
  // composed per human; without it each keeps its own authored skin, which for several tribe bodies is the
  // only one decoded (`cr_hum_body_78.egypt_soldier`), and draws single-coloured.
  const lut = humanPaletteLut(ir, recolourRows(await loadBobAtlasSet()));
  const characterPalette = lut !== undefined ? INDEXED_CHARACTER_PALETTE : undefined;
  // Per-job characters (the `[jobbasegraphics]` join): a missing extra body degrades per look, never
  // failing the sheet, and `undefined` keeps the legacy single-body settler path. The wildlife looks have
  // no resolution path without the human characters, so they attach only when that set built.
  const characterTribes: WorldTribes = [
    tribes[0],
    ...new Set([...tribes.slice(1), ...extraCharacterTribes].filter((tribe) => tribe !== tribes[0])),
  ];
  const [humanCharacters, animalCharacters] = await Promise.all([
    loadCharacters(ir, goods, characterPalette, characterTribes),
    loadAnimalCharacters(ir),
  ]);
  const characters =
    humanCharacters !== undefined && animalCharacters !== undefined
      ? { ...humanCharacters.set, animals: animalCharacters }
      : humanCharacters?.set;
  const { body, head } = await loadBaseHumanLayers(characters !== undefined);
  return { lut, characters, humanCharacters, body, head };
}

/** What the gathering economy, the effects and the signposts draw: their refs and the family pages that
 *  loaded. */
async function loadGathering(
  ir: ContentIr | null,
  goods: readonly GoodRef[],
  shadowStems: ReadonlyMap<string, string>,
) {
  // Gathering economy: the per-good bindings are built against exactly the families that loaded, the same
  // load-then-drop-unloaded contract the building families use. The default yew node stays the
  // `kindLayers.resource` layer, so it is excluded from the loaded families.
  const goodIcons = await loadGoodsIconManifest();
  const gatheringRefs = resolveGatheringRefs(goods, ir, goodIcons);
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
  const stems = gatheringAtlasStems(gatheringRefs);
  if (stumpRef !== undefined) stems.add(stumpRef.stem);
  for (const s of berryBushAtlasStems(berryBushRefs)) stems.add(s);
  for (const s of chestAtlasStems(chestRefs)) stems.add(s);
  for (const s of craftFxAtlasStems(craftFxRefs)) stems.add(s);
  for (const s of munitionAtlasStems(munitionRefs)) stems.add(s);
  for (const s of palisadeAtlasStems(palisadeRefs)) stems.add(s);
  for (const ref of [...Object.values(familyEffects), ...Object.values(footfall)]) {
    if (ref !== undefined) stems.add(ref.layer);
  }
  stems.add(FISH_ATLAS);
  // The signpost families ride the same contract: every per-player bake plus the single-colour fallback.
  stems.add(GUIDEPOST_ATLAS_BAKED);
  for (let p = 0; p < PLAYER_COLOR_COUNT; p++) stems.add(guidepostPlayerAtlas(p));
  const { families, loaded } = await loadGatheringFamilies(stems, shadowStems);
  return {
    gatheringRefs,
    stumpRef,
    berryBushRefs,
    chestRefs,
    craftFxRefs,
    munitionRefs,
    familyEffects,
    footfall,
    palisadeRefs,
    families,
    loaded,
  };
}

/** {@link loadHumanSpriteSheet} with the tables of its characters and buildings kept open to
 *  {@link GrowingSpriteSheet.grow}. */
export async function loadGrowingHumanSpriteSheet(
  goods: readonly GoodRef[] = [],
  tribes: WorldTribes = [VIKING_TRIBE],
  extraCharacterTribes: readonly number[] = [],
  looks?: WorldLooks,
): Promise<GrowingSpriteSheet> {
  // The tree/house/family loads wait for the IR's body-stem → shadow-stem join to attach each atlas's
  // twin. An absent tree or house atlas is the sign `content/` is not populated.
  const ir = await loadIr();
  const shadowStems = shadowStemsByAtlasStem(ir);
  // Every group of pages is asked for at once: none reads another's, and one waiting for another leaves
  // the sheet workers idle.
  const [[tree, house, buildings], { lut, characters, humanCharacters, body, head }, gathering, vehicles] =
    await Promise.all([
      Promise.all([
        loadLayer(TREE_ATLAS, shadowStems.get(TREE_ATLAS)),
        loadLayer(HOUSE_ATLAS, shadowStems.get(HOUSE_ATLAS)),
        loadBuildingSheet(ir, looks, shadowStems),
      ]),
      loadSheetCharacters(ir, goods, tribes, extraCharacterTribes),
      loadGathering(ir, goods, shadowStems),
      // The carts, ships and catapults: their own `cr_veh_body_00` / `ls_vehicles` pages, bound for every
      // tribe the IR rows cover with the base tribe standing in for the rest.
      loadVehicleSheet(ir, tribes[0]),
    ]);
  const {
    gatheringRefs,
    stumpRef,
    berryBushRefs,
    chestRefs,
    craftFxRefs,
    munitionRefs,
    familyEffects,
    footfall,
    palisadeRefs,
    families: gatheringFamilies,
    loaded: gatheringLoaded,
  } = gathering;
  // The frame ids each loaded family atlas actually holds, so the node reducer can mark a level whose bob
  // points outside its own atlas (the original's invisible-state sentinel, freshly-sown wheat) as a
  // draw-nothing level instead of a placeholder.
  const familyFrames = new Map(
    Object.entries(gatheringFamilies).map(
      ([stem, layer]) => [stem, new Set(layer.atlas.frames.keys())] as const,
    ),
  );
  const resourceBinding = buildResourceBinding(gatheringRefs, gatheringLoaded, familyFrames);
  const stockpileBinding = buildStockpileBinding(gatheringRefs, gatheringLoaded);
  const stumpBinding = buildStumpBinding(stumpRef, gatheringLoaded);
  const berryBushBinding = buildBerryBushBinding(berryBushRefs, gatheringLoaded);
  const chestBinding = buildChestBinding(chestRefs, gatheringLoaded);
  const trunkBinding = buildTrunkBinding(gatheringRefs, gatheringLoaded);
  const craftFxBinding = buildCraftFxBinding(craftFxRefs, gatheringLoaded);
  const palisadeBinding = buildPalisadeBinding(palisadeRefs, gatheringLoaded);
  const munitionBinding = buildMunitionBinding(munitionRefs, gatheringLoaded);
  // The building, gathering and vehicle families merge into one map: their served stems are disjoint
  // (`ls_houses_*` vs `ls_ground`/`ls_goods`/`ls_temp`/`ls_mushrooms` vs `cr_veh_*`/`ls_vehicles`), so
  // the merge never collides.
  const families: Record<string, SpriteLayer> = {
    ...buildings.families,
    ...gatheringFamilies,
    ...vehicles.families,
  };
  const guidepostFrames = (layer: string) => ({
    post: { layer, bob: GUIDEPOST_POST_BOB },
    boards: GUIDEPOST_BOARD_BOBS.map((bob) => ({ layer, bob })),
  });
  const guidepostPlayerLayers = Array.from({ length: PLAYER_COLOR_COUNT }, (_, p) => {
    const stem = guidepostPlayerAtlas(p);
    return gatheringLoaded.has(stem) ? stem : undefined;
  });
  // The base frames come from player 0's bake, else the single-colour fallback.
  const guidepostBaseLayer =
    guidepostPlayerLayers[0] ??
    (gatheringLoaded.has(GUIDEPOST_ATLAS_BAKED) ? GUIDEPOST_ATLAS_BAKED : undefined);
  const signpostBinding =
    guidepostBaseLayer !== undefined
      ? {
          signpost: {
            ...guidepostFrames(guidepostBaseLayer),
            byPlayer: guidepostPlayerLayers.map((l) => (l === undefined ? undefined : guidepostFrames(l))),
          },
        }
      : {};
  const growth = { revision: 0 };
  const sheet: WorldSpriteSheet = {
    growth,
    source: body.source,
    atlas: body.atlas,
    bindings: {
      ...buildHumanBindings(sequencesFor(ir, BODY_IMAGELIB), {
        building: buildings.binding,
        resource: resourceBinding,
        ...(stockpileBinding !== undefined ? { stockpile: stockpileBinding } : {}),
        ...(stumpBinding !== undefined ? { stump: stumpBinding } : {}),
        ...(trunkBinding !== undefined ? { trunk: trunkBinding } : {}),
        ...(berryBushBinding !== undefined ? { berrybush: berryBushBinding } : {}),
        ...(chestBinding !== undefined ? { chest: chestBinding } : {}),
        ...(gatheringLoaded.has(FISH_ATLAS)
          ? { fish: { layer: FISH_ATLAS, bobs: FISH_BOBS, ticksPerFrame: 1 } }
          : {}),
      }),
      ...signpostBinding,
      familyEffects: loadedFamilyEffects(familyEffects, gatheringLoaded),
      footfall: loadedFootfall(footfall, gatheringLoaded),
      ...(craftFxBinding !== undefined ? { craftfx: craftFxBinding } : {}),
      ...(palisadeBinding !== undefined ? { palisade: palisadeBinding } : {}),
      ...(vehicles.binding !== undefined ? { vehicle: vehicles.binding } : {}),
      ...(munitionBinding !== undefined ? { munition: munitionBinding } : {}),
    },
    ...(head !== undefined ? { overlays: [head] } : {}),
    // The tree and the default building each draw from their own atlas (distinct id spaces), so they bind
    // as per-kind layers rather than sharing the body atlas the settler uses.
    kindLayers: { resource: tree, building: house },
    // Named families (the multi-.bmd case) - a layer-qualified binding draws its bob from the matching
    // family atlas here, in its own frame-id space. A building family inherits the building kind scale
    // below; resource/stockpile families draw native.
    families,
    kindScales: { building: BUILDING_SCALE },
    // What a worker performs inside its workplace; an unchoreographed trade stays hidden in there.
    inHousePrograms: inHouseProgramLookup(ir, goods),
    ...(craftFxBinding?.byName[HOLY_FIRE_EFFECT_NAME] !== undefined
      ? { holyFire: holyFireLookup(ir, buildings.sources) }
      : {}),
    firingPosts: firingPostLookup(buildings.sources),
    shotShapes: shotShapeLookup(ir),
    playedJobOf: playedJobLookup(ir),
    chimneys: chimneyLookup(ir),
    nightLights: nightLightLookup(ir, HOUSE_ATLAS),
    vehicleLanterns: vehicleLanternLookup(ir, tribes[0]),
    tribeMarks: tribeMarkLookup(ir?.tribes ?? []),
    ...(characters !== undefined ? { characters } : {}),
    ...(vehicles.palette !== undefined ? { vehiclePalette: vehicles.palette } : {}),
    // Human palette LUT: present ⇒ the characters are the indexed atlas and the pool paints each through
    // its own composed palettes; absent ⇒ the baked characters draw as plain sprites.
    ...(lut !== undefined
      ? { palette: lut, ...(characters !== undefined ? { cartDrive: CART_DRIVE } : {}) }
      : {}),
  };
  return {
    sheet,
    async grow(tribe) {
      if ((await humanCharacters?.grow(tribe)) === true) growth.revision++;
    },
    async growLooks(looks) {
      if (!(await buildings.grow(looks))) return;
      Object.assign(families, buildings.families);
      growth.revision++;
    },
  };
}

/**
 * Original behavior: a handcart or ox cart commanded from inside by a trader or a carrier draws as the
 * trader's driving figure, through the human palette patched by the cart's `randompalette.ini` recipe.
 */
const CART_DRIVE: CartDriveBinding = {
  commanderJobs: new Set([JOB_CARRIER, JOB_TRADER]),
  lookJob: JOB_TRADER,
  cartRecipeByVehicleType: { [VEHICLE_HANDCART]: 'handcart', [VEHICLE_OXCART]: 'oxcart' },
};
