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
