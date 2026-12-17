import { mapTextTarget } from '@open-northland/client-shell/settings/store';
import { mapTextTranslator } from '../../map-translation/engine.js';
import { createMissionTranslator, type MissionTranslator } from '../../map-translation/mission-translate.js';
import type { MapDescriptionTranslation } from './map-select/card.js';
import { menuSettings, onSettingsChange, updateSettings } from './settings/state.js';

/** A menu screen's reading of map-authored text, held while the screen is mounted. */
export interface MenuMapTexts extends MapDescriptionTranslation {
  dispose(): void;
}

/** One bridge for the whole menu, so a description translated on one screen is known to the next. */
let shared: MissionTranslator | null = null;
const screens = new Set<() => void>();
/** The bridge lives as long as the page, so its settings subscription is never aborted. */
const MENU_LIFETIME = new AbortController().signal;

function notify(): void {
  for (const repaint of [...screens]) repaint();
}

function bridge(): MissionTranslator {
  if (shared !== null) return shared;
  const created = createMissionTranslator({
    target: () => mapTextTarget(menuSettings(), menuSettings().language),
    language: () => menuSettings().language,
    translator: mapTextTranslator,
    onChange: notify,
  });
  // A change the target does not show (the option, or the game's language picked by name) still
  // moves the menu's own state, so the screens repaint for it too.
  const shown = (): string => `${menuSettings().mapTextTranslation}:${menuSettings().missionBookLanguage}`;
  let last = shown();
  onSettingsChange(() => {
    const before = created.version();
    created.retarget();
    if (created.version() === before && shown() !== last) notify();
    last = shown();
  }, MENU_LIFETIME);
  shared = created;
  return created;
}

/** Subscribes a mounted screen; `repaint` runs when a text it read may now answer differently. */
export function menuMapTexts(repaint: () => void): MenuMapTexts {
  const texts = bridge();
  screens.add(repaint);
  return {
    text: texts.text,
    language: {
      enabled: () => menuSettings().mapTextTranslation,
      choice: () => menuSettings().missionBookLanguage,
      pick: (choice) => {
        void updateSettings({ missionBookLanguage: choice });
      },
    },
    dispose: () => {
      screens.delete(repaint);
      if (screens.size === 0) mapTextTranslator.release();
    },
  };
}
