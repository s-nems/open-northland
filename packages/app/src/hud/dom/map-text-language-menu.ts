import type { MissionBookLanguage } from '@open-northland/client-shell/settings/store';
import { LANGUAGES } from '@open-northland/data';
import { messages } from '@open-northland/i18n';
import { GLYPH } from '@open-northland/ui/icons';
import { type DropdownChoice, dropdownControl } from '@open-northland/ui/parts/dropdown';

/** What a map text language menu reads and stores: the player's translation settings. */
export interface MapTextLanguageControl {
  /** Whether map text translation is on; off, the menu hides. */
  enabled(): boolean;
  choice(): MissionBookLanguage;
  pick(choice: MissionBookLanguage): void;
}

export interface MapTextLanguageMenu {
  readonly root: HTMLElement;
  /** Shows the control's current state; a caller runs it whenever it repaints. */
  sync(): void;
}

/**
 * The glyph button whose list picks the language a map's own texts read in: the game's language,
 * one of the game's languages, or the original. `className` is its dropdown skin.
 */
export function mapTextLanguageMenu(className: string, control: MapTextLanguageControl): MapTextLanguageMenu {
  const copy = messages().hud.missionBook;
  // Each language names itself, as the settings' language list does.
  const names = messages().mainMenu.settings.languageNames;
  const entries: readonly DropdownChoice<MissionBookLanguage>[] = [
    { id: 'auto', label: copy.translateAuto },
    ...LANGUAGES.map((language) => ({ id: language, label: names[language] })),
    { id: 'original', label: copy.translateOriginal },
  ];
  const dropdown = dropdownControl<MissionBookLanguage>({
    label: copy.translate,
    className,
    entries,
    active: control.choice(),
    onPick: control.pick,
    glyph: GLYPH.translate,
    note: copy.translateHint,
  });
  const sync = (): void => {
    dropdown.root.hidden = !control.enabled();
    dropdown.setActive(control.choice());
  };
  sync();
  return { root: dropdown.root, sync };
}
