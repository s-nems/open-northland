import {
  type MissionBriefSource,
  type MissionBriefWorld,
  type MissionReader,
  missionReader,
} from '../../game/map/mission-brief.js';
import type { LocalizedMapString } from '../../game/map/strings.js';
import type { MissionBookTranslation } from '../../hud/dom/mission-book/index.js';
import { type Locale, messages } from '../../i18n/index.js';
import { mapTextTranslator } from '../../map-translation/engine.js';
import { createMissionTranslator } from '../../map-translation/mission-translate.js';
import {
  mapTextTarget,
  onStoredSettingsChange,
  patchStoredSettings,
  readStoredSettings,
} from '../settings/store.js';

export interface MissionTextsDeps {
  /** The world's briefing; absent, the world has no mission book. */
  readonly source: MissionBriefSource | undefined;
  readonly world: MissionBriefWorld;
  /** The map's strings as authored. */
  readonly mapText: (stringId: number) => string | undefined;
  /** The same strings with the language each reads in; absent for a scene, whose strings are the app's. */
  readonly missionText: ((stringId: number) => LocalizedMapString | undefined) | undefined;
  /** The language the world booted in. */
  readonly language: Locale;
}

/** A world's mission texts as its book reads them, translated on the device when the player asks. */
export interface MissionTexts {
  readonly mission: MissionReader | undefined;
  /** Bumped when a translation changes what the book shows. */
  readonly version: () => number;
  readonly book: MissionBookTranslation;
  dispose(): void;
}

export function createMissionTexts(deps: MissionTextsDeps): MissionTexts {
  let settings = readStoredSettings();
  const translator = createMissionTranslator({
    target: () => mapTextTarget(settings, deps.language),
    language: () => deps.language,
    translator: mapTextTranslator,
    // The book rebuilds by `version`, which the frame loop reads.
    onChange: () => undefined,
  });
  const stopSettings = onStoredSettingsChange((next) => {
    settings = next;
    translator.retarget();
  });
  const { missionText } = deps;
  const goalText =
    missionText === undefined
      ? deps.mapText
      : (stringId: number): string | undefined => {
          const found = missionText(stringId);
          return found === undefined ? undefined : translator.text(found);
        };
  return {
    mission:
      deps.source === undefined
        ? undefined
        : // A landed translation re-reads the goal list even while the clock is held.
          translator.reader(missionReader(deps.source, deps.world, goalText, translator.version)),
    version: translator.version,
    book: {
      language: {
        enabled: () => settings.mapTextTranslation,
        choice: () => settings.missionBookLanguage,
        pick: (choice) => {
          void patchStoredSettings({ missionBookLanguage: choice });
        },
      },
      notice: () => (translator.unavailable() ? messages().hud.missionBook.translateUnavailable : null),
    },
    dispose() {
      stopSettings();
      translator.dispose();
      mapTextTranslator.release();
    },
  };
}
