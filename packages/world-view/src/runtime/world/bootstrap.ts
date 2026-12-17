import { readStoredSettings } from '@open-northland/client-shell/settings/store';
import { loadBerthPostArt } from '@open-northland/content/gui/berth-post-art';
import { loadGuiStrings } from '@open-northland/content/gui/gfx';
import { loadMapPingPinArt } from '@open-northland/content/gui/map-ping-pin-art';
import { installOriginalNames } from '@open-northland/content/gui/original-names';
import { installPersonalNames } from '@open-northland/content/gui/personal-names';
import { loadPlanRoadArt } from '@open-northland/content/gui/plan-road-art';
import { loadPlanStakeArt } from '@open-northland/content/gui/plan-stake-art';
import { loadRallyBannerArt } from '@open-northland/content/gui/rally-banner-art';
import { loadSiteEarthArt } from '@open-northland/content/gui/site-earth-art';
import {
  loadRuntimeRealContent,
  logRealContentGaps,
  type RealContentMerge,
} from '@open-northland/content/real-content';
import { StaleContentError } from '@open-northland/data';
import { localeParam } from '@open-northland/i18n';
import { isSoftwareRenderer } from '@open-northland/platform/hardware';
import { postFxParam } from '@open-northland/platform/url-params';
import type { SpriteSheet, TerrainTextureSet } from '@open-northland/render';
import { gpuAdapterName, WorldRenderer } from '@open-northland/render';
import type { Application } from 'pixi.js';
import { enhancementsOf } from '../../graphics/enhancements.js';
import { haltOnMissingContent } from './halt.js';

/** Stands for a boot {@link loadLocalizedRealContentOrHalt} halted. */
export const CONTENT_HALTED = Symbol('content halted');

/**
 * The real content a playable entry boots on, `null` when `content/` is absent, or {@link CONTENT_HALTED}
 * once content another build generated halted the boot with the game's notice.
 */
export async function loadLocalizedRealContentOrHalt(
  params: URLSearchParams,
): Promise<RealContentMerge | null | typeof CONTENT_HALTED> {
  try {
    return await loadLocalizedRealContent(params);
  } catch (err) {
    if (!(err instanceof StaleContentError)) throw err;
    haltOnMissingContent(err);
    return CONTENT_HALTED;
  }
}

/**
 * With real content, the session language's original game-object names replace the authored catalog
 * names before any surface reads them; a bare checkout keeps the authored names.
 */
async function loadLocalizedRealContent(params: URLSearchParams): Promise<RealContentMerge | null> {
  const locale = localeParam(params);
  const [realContent, strings] = await Promise.all([
    loadRuntimeRealContent(),
    loadGuiStrings(locale),
    installPersonalNames(locale),
  ]);
  if (realContent === null) return null;
  logRealContentGaps(realContent);
  if (strings !== null) installOriginalNames(locale, strings, realContent.content);
  return realContent;
}

/**
 * The retained world renderer both playable entries draw through; the caller still sets the terrain.
 * Post-fx follows the stored graphics setting; an explicit `?postfx` wins for the session, so
 * captures and diagnostics stay reproducible whatever the machine's stored choice.
 */
export async function createWorldRenderer(
  app: Application,
  params: URLSearchParams,
  sheet: SpriteSheet | undefined,
  playerColourOf?: (player: number) => number,
): Promise<WorldRenderer> {
  const [planStakes, planRoads, berthPost, mapPingPin, siteEarth, rallyBanner] = await Promise.all([
    loadPlanStakeArt(),
    loadPlanRoadArt(),
    loadBerthPostArt(),
    loadMapPingPinArt(),
    loadSiteEarthArt(),
    loadRallyBannerArt(),
  ]);
  // One read, so a write landing mid-construction cannot hand the renderer a mixed snapshot.
  const stored = readStoredSettings();
  return new WorldRenderer(app, {
    enhancements: enhancementsOf(stored),
    bloodEnabled: stored.blood,
    bonesFade: stored.bonesFade,
    equipmentEffects: stored.equipmentEffects,
    sheet,
    viewSmoothing: true,
    spriteSmoothing: stored.spriteSmoothing,
    postFx: postFxParam(params) ?? stored.postFxEnabled,
    ...(playerColourOf !== undefined ? { playerColourOf } : {}),
    planStakes,
    planRoads,
    berthPost,
    mapPingPin,
    siteEarth,
    rallyBanner,
    softwareRenderer: isSoftwareRenderer(gpuAdapterName(app)),
  });
}

/** The minimap's ground colours from the terrain set's per-type debug colours. */
export function terrainColourOption(terrain: TerrainTextureSet): {
  readonly terrainColour: (typeId: number) => number | undefined;
} {
  return { terrainColour: (t: number) => terrain.cellFor(t)?.fallbackColour };
}
