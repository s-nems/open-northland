import { StaleContentError } from '@open-northland/data';
import type { SpriteSheet, TerrainTextureSet } from '@open-northland/render';
import { WorldRenderer } from '@open-northland/render';
import type { Application } from 'pixi.js';
import { loadBerthPostArt } from '../../content/gui/berth-post-art.js';
import { loadGuiStrings } from '../../content/gui/gfx.js';
import { loadMapPingPinArt } from '../../content/gui/map-ping-pin-art.js';
import { installOriginalNames } from '../../content/gui/original-names.js';
import { installPersonalNames } from '../../content/gui/personal-names.js';
import { loadPlanRoadArt } from '../../content/gui/plan-road-art.js';
import { loadPlanStakeArt } from '../../content/gui/plan-stake-art.js';
import { loadRallyBannerArt } from '../../content/gui/rally-banner-art.js';
import { loadSiteEarthArt } from '../../content/gui/site-earth-art.js';
import {
  loadRuntimeRealContent,
  logRealContentGaps,
  type RealContentMerge,
} from '../../content/real-content.js';
import { diag } from '../../diag/index.js';
import { reportProblem } from '../../diag/report/problem.js';
import { localeParam, messages } from '../../i18n/index.js';
import { dismissBootProgress } from '../boot/progress.js';
import { enhancementsOf } from '../graphics/enhancements.js';
import { mountMessage, navButton } from '../overlay.js';
import { postFxParam } from '../params.js';
import { releaseDocument } from '../platform/navigation-guard.js';
import { readStoredSettings } from '../settings/store.js';
import type { GameViewDeps } from './game-view.js';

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
  });
}

/** Halt a playable boot on missing terrain or content another build generated, offering the way back
 *  to the menu, which boots without `content/`. */
export function haltOnMissingContent(err: Error): void {
  const copy = messages().common;
  const stale = err instanceof StaleContentError;
  diag.warn('content', `real content unavailable: ${err.message}`);
  dismissBootProgress();
  releaseDocument();
  mountMessage(copy.missingContentTitle, stale ? copy.staleContentDetail : copy.missingTerrainDetail, [
    navButton(copy.backToMenu, false, ''),
  ]);
}

/** Halt a boot that gets no WebGL context, which a browser refuses after a GPU driver failure until it
 *  restarts. Reported, since a lost context the page saw may have been missed. */
export function haltOnMissingGraphics(): void {
  const copy = messages().common;
  diag.error('gpu', 'no webgl context for a new world');
  reportProblem({ trigger: 'context-lost', facts: { freshContext: false, atBoot: true } });
  dismissBootProgress();
  releaseDocument();
  mountMessage(copy.graphicsUnavailableTitle, copy.graphicsUnavailableDetail, [
    navButton(copy.backToMenu, false, ''),
  ]);
}

/** Halt a boot whose map has a script the game cannot read, rather than play the map without it. */
export function haltOnUnreadableScript(): void {
  const copy = messages().common;
  dismissBootProgress();
  releaseDocument();
  mountMessage(copy.unreadableScriptTitle, copy.unreadableScriptDetail, [
    navButton(copy.backToMenu, false, ''),
  ]);
}

/** Halt a boot whose map the game refuses to load, saying why in `reason`, rather than play part of it. */
export function haltOnRefusedMap(mapId: string, reason: string): void {
  diag.warn('content', `map ${mapId} refused: ${reason}`);
  dismissBootProgress();
  releaseDocument();
  mountMessage(messages().refusedMap.cannotPlay, reason, [
    navButton(messages().common.backToMenu, false, ''),
  ]);
}

/** Halt a boot whose address names a sub-map its map does not list, or no sub-map id at all. */
export function haltOnUnknownSubMap(mapId: string | null, subMap: string): void {
  const copy = messages().common;
  diag.warn('boot', `no sub-map ${JSON.stringify(subMap)} in map ${JSON.stringify(mapId)}`);
  dismissBootProgress();
  releaseDocument();
  mountMessage(copy.unknownSubMapTitle, copy.unknownSubMapDetail, [navButton(copy.backToMenu, false, '')]);
}

/** Halt a boot whose staged save failed to restore. The staged bytes are already consumed, so the
 *  next boot of the same URL starts fresh instead of looping the failure. `detail` replaces the
 *  generic line when the boot knows what the player can act on. */
export function haltOnFailedRestore(err: unknown, detail?: string): void {
  const copy = messages().common;
  diag.warn('boot', `staged save restore failed: ${String(err)}`);
  dismissBootProgress();
  releaseDocument();
  mountMessage(copy.loadFailedTitle, detail ?? copy.loadFailedDetail, [
    navButton(copy.backToMenu, false, ''),
  ]);
}

/** The minimap's ground colours from the terrain set's per-type debug colours. */
export function terrainColourOption(terrain: TerrainTextureSet): Pick<GameViewDeps, 'terrainColour'> {
  return { terrainColour: (t: number) => terrain.cellFor(t)?.fallbackColour };
}
