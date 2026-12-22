// @vitest-environment jsdom

import type { MissionBookLanguage } from '@open-northland/client-shell/settings/store';
import { setActiveLocale } from '@open-northland/i18n';
import { beforeEach, describe, expect, it } from 'vitest';
import { mapTextLanguageMenu } from '../../../src/hud/dom/map-text-language-menu.js';

function mount(state: { enabled: boolean; choice: MissionBookLanguage }) {
  const picks: MissionBookLanguage[] = [];
  const menu = mapTextLanguageMenu('skin', {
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
});
