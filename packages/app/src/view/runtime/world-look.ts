import type { MenuSettings } from '@open-northland/client-shell/settings/store';
import type { WorldEnhancements, WorldRenderer } from '@open-northland/render';
import {
  detailModeOf,
  drawnEnhancementsOf,
  enhancementsOf,
} from '@open-northland/world-view/graphics/enhancements';
import { applyWhenWarmed } from '@open-northland/world-view/graphics/shader-warmup';
import type { LiveGameSettingsDeps } from './game-live-settings.js';

/** The player's picture settings over the world's renderer, as the settings page changes them in play. */
export interface WorldLook {
  readonly settings: Pick<
    LiveGameSettingsDeps,
    | 'setSelectionStyle'
    | 'setHoverOutline'
    | 'setGroupNumbersShown'
    | 'setGraphicsEnhancements'
    | 'setDistantDetail'
    | 'setBloodEnabled'
    | 'setBonesFade'
    | 'setEquipmentEffects'
  >;
  readonly setWeatherDrawn: (drawn: boolean) => void;
  /** The always-on HUD hides or shows, over the settings as they stand. */
  chromeHidden(hidden: boolean, settings: MenuSettings): void;
}

/** Turning an effect on may need its programs linked first; turning it off draws nothing new. */
const turnedOn = (enabled: boolean): boolean => enabled;

/** Applies the `stored` settings the world view reads; the effects' own were applied as it was built. */
export function createWorldLook(renderer: WorldRenderer, stored: MenuSettings): WorldLook {
  let hidden = false;
  // While the chrome hides, the ghost marks stay off: a screenshot or a recording wants the plain
  // world. The stored settings keep their values, so showing the chrome applies them again.
  const setGraphicsEnhancements = applyWhenWarmed((next: WorldEnhancements) =>
    renderer.setGraphicsEnhancements(drawnEnhancementsOf(next, hidden)),
  );
  const settings: WorldLook['settings'] = {
    setSelectionStyle: (style) => renderer.setSelectionStyle(style),
    setHoverOutline: (enabled) => renderer.setHoverOutline(enabled),
    setGroupNumbersShown: (shown) => renderer.setGroupNumbersShown(shown),
    setGraphicsEnhancements,
    setDistantDetail: (enabled) => renderer.setDetailMode(detailModeOf(enabled)),
    setBloodEnabled: applyWhenWarmed((enabled) => renderer.setBloodEnabled(enabled), turnedOn),
    setBonesFade: (fades) => renderer.setBonesFade(fades),
    setEquipmentEffects: (shown) => renderer.setEquipmentEffects(shown),
  };
  settings.setSelectionStyle(stored.selectionStyle);
  settings.setHoverOutline(stored.hoverOutline);
  settings.setGroupNumbersShown(stored.groupNumbers);
  settings.setDistantDetail(stored.distantDetail);
  return {
    settings,
    setWeatherDrawn: applyWhenWarmed((drawn) => renderer.setWeatherEnabled(drawn), turnedOn),
    chromeHidden(next, current) {
      hidden = next;
      setGraphicsEnhancements(enhancementsOf(current));
    },
  };
}
