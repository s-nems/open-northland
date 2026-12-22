import { LOCALE_CODES, type Locale, messages } from '@open-northland/i18n';
import { readOnlyValue, segControl, settingRow, settingsHeading, sliderControl } from './controls.js';
import type { SettingsPageStore } from './page.js';
import { markSegment, markSlider, switchRow } from './rows.js';
import { SCROLL_SPEED_MAX, SCROLL_SPEED_MIN } from './store.js';

const SCROLL_SPEED_STEP = 0.05;

/** `originalGamePath` is where the shell found the original game, null until or unless it says. */
export function gameplaySettingsRows(
  store: SettingsPageStore,
  pickLanguage: (locale: Locale) => void,
  originalGamePath: string | null,
): HTMLElement[] {
  const text = messages().mainMenu.settings;
  const settings = store.current();
  const language = segControl(
    LOCALE_CODES.map((locale) => ({ id: locale, label: text.languageNames[locale] })),
    settings.language,
    pickLanguage,
  );
  markSegment(language.root, 'language');
  const scrollSpeedRow = (
    key: 'keyboardScrollSpeed' | 'edgeScrollSpeed' | 'dragScrollSpeed',
    focus: string,
  ): HTMLDivElement => {
    const control = sliderControl(text[key], {
      min: SCROLL_SPEED_MIN,
      max: SCROLL_SPEED_MAX,
      step: SCROLL_SPEED_STEP,
      value: settings[key],
      onCommit: (speed) => {
        void store.update({ [key]: speed });
      },
      live: true,
    });
    markSlider(control, focus);
    return settingRow(text[key], control);
  };
  const noticeRow = (
    key: 'noticeNewSoldier' | 'noticeAdultMan' | 'noticeAdultWoman',
    focus: string,
  ): HTMLDivElement => switchRow(store, key, { label: text[key], focus, tip: text[`${key}Tip`] });
  return [
    settingRow(
      text.language,
      language.root,
      store.bootOwnedChangesDeferred === true ? { tip: text.nextGameTip } : undefined,
    ),
    switchRow(store, 'mapTextTranslation', {
      label: text.mapTextTranslation,
      focus: 'map-text-translation',
      tip: text.mapTextTranslationTip,
    }),
    settingsHeading(text.cameraHeading),
    scrollSpeedRow('keyboardScrollSpeed', 'keyboard-scroll-speed'),
    scrollSpeedRow('edgeScrollSpeed', 'edge-scroll-speed'),
    switchRow(store, 'edgeScrollEnabled', { label: text.edgeScroll, focus: 'edge-scroll' }),
    scrollSpeedRow('dragScrollSpeed', 'drag-scroll-speed'),
    switchRow(store, 'invertDragScroll', {
      label: text.invertDragScroll,
      focus: 'invert-drag-scroll',
      tip: text.invertDragScrollTip,
    }),
    settingsHeading(text.noticesHeading),
    noticeRow('noticeNewSoldier', 'notice-new-soldier'),
    noticeRow('noticeAdultMan', 'notice-adult-man'),
    noticeRow('noticeAdultWoman', 'notice-adult-woman'),
    settingsHeading(text.debugHeading),
    switchRow(store, 'debugToolsEnabled', {
      label: text.debugTools,
      focus: 'debug-tools',
      tip: text.debugToolsTip,
    }),
    switchRow(store, 'autoErrorReports', {
      label: text.autoReports,
      focus: 'auto-reports',
      tip: text.autoReportsTip,
    }),
    settingRow(
      text.originalGame,
      readOnlyValue(
        originalGamePath ??
          settings.originalGameFolder ??
          settings.originalGameLabel ??
          text.originalGameUnknown,
      ),
      { tip: text.originalGameTip },
    ),
  ];
}
