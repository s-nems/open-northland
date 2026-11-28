import type { LocalizedMapString } from '../../game/map/strings.js';
import type { Locale } from '../../i18n/index.js';
import {
  createMissionTranslator,
  type MissionTranslator,
  type TranslateChoice,
} from '../../i18n/translate/mission-translate.js';
import { sharedMapTextTranslator, shutdownSharedMapTextTranslator } from '../../i18n/translate/service.js';
import { menuSettings, onSettingsChange, updateSettings } from './settings/state.js';

/** The translation surface a menu screen reads map-authored text through. */
export interface MenuMapTextReader {
  text(found: LocalizedMapString): string;
  target(): Locale | null;
  enabled(): boolean;
  /** The shared mission-book language choice, also used by the map-selection card. */
  translateChoice(): TranslateChoice;
  /** Changes the shared choice, so the mission book and map descriptions stay in sync. */
  setTranslateChoice(choice: TranslateChoice): void;
  dispose(): void;
}

/** One bridge for the menu: map cards and the lobby share its in-flight and completed text cache. */
let shared: MissionTranslator | null = null;
const settingsLifetime = new AbortController();
const listeners = new Set<() => void>();

function targetLanguage(): Locale | null {
  const settings = menuSettings();
  if (settings.missionBookLanguage === 'original') return null;
  return settings.missionBookLanguage === 'auto' ? settings.language : settings.missionBookLanguage;
}

function notify(): void {
  for (const listener of [...listeners]) listener();
}

function translator(): MissionTranslator {
  if (shared !== null) return shared;
  const initial = menuSettings();
  let lastTarget = targetLanguage();
  let lastChoice = initial.missionBookLanguage;
  let lastLanguage = initial.language;
  let lastEnabled = initial.mapTextTranslation;
  // The engine resolves per batch: a closed screen releases the shared translator, and the next
  // read spawns a fresh one instead of asking a disposed engine.
  shared = createMissionTranslator({
    target: targetLanguage,
    enabled: () => menuSettings().mapTextTranslation,
    translator: {
      translate: (texts, from, to) => sharedMapTextTranslator().translate(texts, from, to),
    },
    onChange: notify,
  });
  onSettingsChange((settings) => {
    const nextTarget = targetLanguage();
    if (
      nextTarget === lastTarget &&
      settings.missionBookLanguage === lastChoice &&
      settings.language === lastLanguage &&
      settings.mapTextTranslation === lastEnabled
    ) {
      return;
    }
    lastTarget = nextTarget;
    lastChoice = settings.missionBookLanguage;
    lastLanguage = settings.language;
    lastEnabled = settings.mapTextTranslation;
    const before = shared?.version() ?? 0;
    shared?.retarget();
    if (shared?.version() === before) notify();
  }, settingsLifetime.signal);
  return shared;
}

/** Subscribe a mounted menu surface; dispose it when the screen leaves the menu. */
export function menuMapTextReader(onChange: () => void): MenuMapTextReader {
  const bridge = translator();
  listeners.add(onChange);
  return {
    text(found) {
      // A null source means the menu's own locale; the optional mission-book target may differ.
      return bridge.text({ text: found.text, lang: found.lang ?? menuSettings().language });
    },
    target: targetLanguage,
    enabled: () => menuSettings().mapTextTranslation,
    translateChoice: () => menuSettings().missionBookLanguage,
    setTranslateChoice: (choice) => {
      void updateSettings({ missionBookLanguage: choice });
    },
    dispose: () => {
      listeners.delete(onChange);
      // The last menu surface gone — the screen left — the shared engine goes with it; the next
      // screen that reads foreign text spawns a fresh one from the device cache.
      if (listeners.size === 0) shutdownSharedMapTextTranslator();
    },
  };
}
