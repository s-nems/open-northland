import {
  mapTextTarget,
  onStoredSettingsChange,
  patchStoredSettings,
  readStoredSettings,
} from '@open-northland/client-shell/settings/store';
import type { LocalizedMapString } from '@open-northland/content/map/strings';
import { type Locale, messages } from '@open-northland/i18n';
import {
  type MissionBriefSource,
  type MissionBriefWorld,
  type MissionReader,
  missionReader,
} from '@open-northland/world/game/map/mission-brief';
import type { MissionBookTranslation } from '../../hud/dom/mission-book/index.js';
import { mapTextTranslator } from '../../map-translation/engine.js';
import { createMissionTranslator } from '../../map-translation/mission-translate.js';

export interface MissionTextsDeps {
  /** The world's briefing; absent, the world has no mission book. */
  readonly source: MissionBriefSource | undefined;
  readonly world: MissionBriefWorld;
  /** The map's strings as authored. */
  readonly mapText: (stringId: number) => string | undefined;
  /** The same strings with the language each reads in. Absent for a scene: its texts are the app's
   *  own and never translate. */
  readonly missionText: ((stringId: number) => LocalizedMapString | undefined) | undefined;
  /** The language the world booted in. */
  readonly language: Locale;
}

/** A world's mission texts as its book reads them, translated on the device when the player asks. */
export interface MissionTexts {
  readonly mission: MissionReader | undefined;
  /** Bumped when a translation changes what the book shows. */
  readonly version: () => number;
  /** Absent for a scene: its texts are the app's own, in the reader's language. */
  readonly book: MissionBookTranslation | undefined;
  dispose(): void;
}

export function createMissionTexts(deps: MissionTextsDeps): MissionTexts {
  const { source, missionText } = deps;
  if (missionText === undefined) {
    return {
      mission: source === undefined ? undefined : missionReader(source, deps.world, deps.mapText),
      version: () => 0,
      book: undefined,
      dispose: () => undefined,
    };
  }
  let settings = readStoredSettings();
  /** Bumped when the language menu's own state moves, which a target change alone does not show. */
  let menuRevision = 0;
  const translator = createMissionTranslator({
    target: () => mapTextTarget(settings, deps.language),
    language: () => deps.language,
    translator: mapTextTranslator,
    // The book rebuilds by `version`, which the frame loop reads.
    onChange: () => undefined,
  });
  const stopSettings = onStoredSettingsChange((next) => {
    if (
      next.mapTextTranslation !== settings.mapTextTranslation ||
      next.missionBookLanguage !== settings.missionBookLanguage
    ) {
      menuRevision++;
    }
    settings = next;
    translator.retarget();
  });
  const version = (): number => translator.version() + menuRevision;
  const goalText = (stringId: number): string | undefined => {
    const found = missionText(stringId);
    return found === undefined ? undefined : translator.text(found);
  };
  return {
    mission:
      source === undefined
        ? undefined
        : // A landed translation re-reads the goal list even while the clock is held.
          translator.reader(missionReader(source, deps.world, goalText, translator.version)),
    version,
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
