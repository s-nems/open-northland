// @vitest-environment jsdom
import { LANGUAGES } from '@open-northland/data';
import { beforeEach, describe, expect, it } from 'vitest';
import { mapTextLanguageMenu } from '../../../../src/hud/dom/parts/map-text-language-menu.js';
import { messages, setActiveLocale } from '../../../../src/i18n/index.js';
import type { MissionBookLanguage } from '../../../../src/view/settings/store.js';

function mount(state: { enabled: boolean; choice: MissionBookLanguage }) {
  const picks: MissionBookLanguage[] = [];
  const menu = mapTextLanguageMenu('skin', 'place', {
    enabled: () => state.enabled,
    choice: () => state.choice,
    pick: (choice) => picks.push(choice),
  });
  const options = (): HTMLButtonElement[] => [
    ...menu.root.querySelectorAll<HTMLButtonElement>('[role="option"]'),
  ];
  return { menu, picks, options };
}

describe('mapTextLanguageMenu', () => {
  beforeEach(() => {
    setActiveLocale('eng');
    // jsdom has no popover API, so the list's opening is a no-op.
    const proto = HTMLElement.prototype as { showPopover?: () => void; hidePopover?: () => void };
    proto.showPopover = () => undefined;
    proto.hidePopover = () => undefined;
  });

  it("lists the game's language, every language by its own name, the original and the machine note", () => {
    const { menu, options } = mount({ enabled: true, choice: 'auto' });
    const copy = messages().hud.missionBook;
    const names = messages().mainMenu.settings.languageNames;
    expect(options().map((option) => option.textContent)).toEqual([
      copy.translateAuto,
      ...LANGUAGES.map((language) => names[language]),
      copy.translateOriginal,
    ]);
    expect(menu.root.querySelector('.skin-note')?.textContent).toBe(copy.translateHint);
    expect(menu.root.classList.contains('place')).toBe(true);
    const button = menu.root.querySelector('button');
    expect(button?.getAttribute('aria-label')).toBe(copy.translate);
    expect(button?.querySelector('svg')).not.toBeNull();
  });

  it('stores a pick and marks the stored choice on the next sync', () => {
    const state: { enabled: boolean; choice: MissionBookLanguage } = { enabled: true, choice: 'auto' };
    const { menu, picks, options } = mount(state);
    const german = options().find((option) => option.textContent === 'Deutsch');
    german?.click();
    expect(picks).toEqual(['ger']);
    expect(german?.getAttribute('aria-selected')).toBe('false');
    state.choice = 'ger';
    menu.sync();
    expect(german?.getAttribute('aria-selected')).toBe('true');
    // The glyph stays the button's face whatever is chosen.
    expect(menu.root.querySelector('button')?.querySelector('svg')).not.toBeNull();
  });

  it('hides while the option is off', () => {
    const state: { enabled: boolean; choice: MissionBookLanguage } = { enabled: false, choice: 'auto' };
    const { menu } = mount(state);
    expect(menu.root.hidden).toBe(true);
    state.enabled = true;
    menu.sync();
    expect(menu.root.hidden).toBe(false);
  });
});
