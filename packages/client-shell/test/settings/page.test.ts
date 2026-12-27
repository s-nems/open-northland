// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createSettingsPage, initialSettingsMemory } from '../../src/settings/page.js';
import { defaultSettings, type MenuSettings } from '../../src/settings/store.js';

afterEach(() => document.body.replaceChildren());

describe('a page shown outside the game', () => {
  it('leaves out the tabs and rows its subset names, a heading left without rows, and says why', () => {
    const page = createSettingsPage({
      settings: {
        current: defaultSettings,
        update: async () => true,
        pinnedUiScale: null,
        effectiveUiScaleFor: (factor) => factor,
      },
      memory: { ...initialSettingsMemory(), tab: 'gameplay' },
      signal: new AbortController().signal,
      subset: {
        tabs: ['graphics', 'gameplay'],
        hiddenRows: new Set(['notice-new-soldier', 'notice-adult-man', 'notice-adult-woman', 'language']),
        restores: new Set(),
        note: () => 'Only what applies here.',
      },
    });
    document.body.append(page.el);
    page.render();
    const tabs = [...document.querySelectorAll('.main-menu__settings-tab')].map((tab) => tab.textContent);
    expect(tabs).toHaveLength(2);
    expect(document.querySelector('[data-settings-focus^="notice-"]')).toBeNull();
    expect(document.querySelector('[data-settings-focus^="language"]')).toBeNull();
    expect(document.querySelector('[data-settings-focus="keyboard-scroll-speed"]')).not.toBeNull();
    // Of the three headings, the notices' lost every row under it.
    expect(document.querySelectorAll('.main-menu__settings-heading')).toHaveLength(2);
    expect(document.querySelector('.main-menu__settings-subset')?.textContent).toBe(
      'Only what applies here.',
    );
  });
});

describe('„Przywróć domyślne” on a page shown outside the game', () => {
  it('sets back only the settings the subset’s rows write', async () => {
    const written: Partial<MenuSettings>[] = [];
    const current: MenuSettings = {
      ...defaultSettings(),
      keyboardScrollSpeed: 2,
      edgeScrollSpeed: 2,
      volumes: { ...defaultSettings().volumes, music: 0 },
    };
    const page = createSettingsPage({
      settings: {
        current: () => current,
        update: async (patch) => {
          written.push(patch);
          return true;
        },
        pinnedUiScale: null,
        effectiveUiScaleFor: (factor) => factor,
      },
      memory: { ...initialSettingsMemory(), tab: 'gameplay' },
      signal: new AbortController().signal,
      subset: {
        tabs: ['gameplay'],
        hiddenRows: new Set(['edge-scroll-speed']),
        restores: new Set(['keyboardScrollSpeed']),
        note: () => 'Only what applies here.',
      },
    });
    document.body.append(page.el);
    page.render();
    page.el.querySelector<HTMLButtonElement>('[data-settings-focus="restore"]')?.click();
    await vi.waitFor(() => expect(written).toHaveLength(1));
    expect(written[0]).toEqual({ keyboardScrollSpeed: defaultSettings().keyboardScrollSpeed });
  });
});

describe('the menu’s scale', () => {
  const pageIn = (inGame: boolean) => {
    const written: Partial<MenuSettings>[] = [];
    const current: MenuSettings = { ...defaultSettings(), menuScaleFactor: 1.5, uiScaleFactor: 0.8 };
    const page = createSettingsPage({
      settings: {
        current: () => current,
        update: async (patch) => {
          written.push(patch);
          return true;
        },
        pinnedUiScale: null,
        effectiveUiScaleFor: (factor) => factor,
        inGame,
      },
      memory: initialSettingsMemory(),
      signal: new AbortController().signal,
    });
    document.body.append(page.el);
    page.render();
    const control = <T extends HTMLElement>(key: string) =>
      page.el.querySelector<T>(`[data-settings-focus="${key}"]`);
    return { written, control };
  };

  it('has a slider of its own in the menu, beside the game’s', () => {
    const { written, control } = pageIn(false);
    expect(control('ui-scale')).not.toBeNull();
    const slider = control<HTMLInputElement>('menu-scale');
    if (slider === null) throw new Error('no slider for the menu');
    slider.value = '1.2';
    slider.dispatchEvent(new Event('change'));
    expect(written).toEqual([{ menuScaleFactor: 1.2 }]);
  });

  it('has no row in a game, whose „Przywróć domyślne” leaves it alone', async () => {
    // jsdom has no fullscreen, which restoring the display mode reads.
    Object.defineProperty(document, 'fullscreenElement', { value: null, configurable: true });
    const { written, control } = pageIn(true);
    expect(control('menu-scale')).toBeNull();
    control('restore')?.click();
    await vi.waitFor(() =>
      expect(written[0]).toHaveProperty('uiScaleFactor', defaultSettings().uiScaleFactor),
    );
    expect(written.some((patch) => 'menuScaleFactor' in patch)).toBe(false);
  });
});
