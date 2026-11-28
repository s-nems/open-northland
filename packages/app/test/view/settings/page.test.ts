// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createSettingsPage, initialSettingsMemory } from '../../../src/view/settings/page.js';
import { defaultSettings, type MenuSettings } from '../../../src/view/settings/store.js';

afterEach(() => document.body.replaceChildren());

/** A settings tab of a page, opened from a game or from the main menu. */
function settingsTab(tab: 'audio' | 'gameplay', inGame: boolean): void {
  const page = createSettingsPage({
    settings: {
      current: defaultSettings,
      update: async () => true,
      pinnedUiScale: null,
      effectiveUiScaleFor: (factor) => factor,
      ...(inGame ? { inGame: true } : {}),
    },
    memory: { ...initialSettingsMemory(), tab },
    signal: new AbortController().signal,
  });
  document.body.append(page.el);
  page.render();
}

describe('the music source choice', () => {
  it('shows in a game and not in the main menu', () => {
    settingsTab('audio', false);
    expect(document.querySelector('[data-settings-focus^="music-source"]')).toBeNull();
    document.body.replaceChildren();
    settingsTab('audio', true);
    expect(document.querySelector('[data-settings-focus^="music-source"]')).not.toBeNull();
  });
});

describe('the notice filters', () => {
  it('toggle in the gameplay tab, one row each for the soldier and the grown man and woman', () => {
    settingsTab('gameplay', false);
    for (const focus of ['notice-new-soldier', 'notice-adult-man', 'notice-adult-woman']) {
      const control = document.querySelector<HTMLButtonElement>(`[data-settings-focus="${focus}"]`);
      expect(control).not.toBeNull();
      expect(control?.getAttribute('aria-label')).not.toBeNull();
    }
  });

  it('patch only their own setting when pressed', async () => {
    const patches: Partial<MenuSettings>[] = [];
    const page = createSettingsPage({
      settings: {
        current: defaultSettings,
        update: async (patch) => {
          patches.push(patch);
          return true;
        },
        pinnedUiScale: null,
        effectiveUiScaleFor: (factor) => factor,
      },
      memory: { ...initialSettingsMemory(), tab: 'gameplay' },
      signal: new AbortController().signal,
    });
    document.body.append(page.el);
    page.render();
    const toggle = document.querySelector<HTMLButtonElement>('[data-settings-focus="notice-new-soldier"]');
    if (toggle === null) throw new Error('the notice-new-soldier toggle is missing');
    toggle.click();
    await Promise.resolve();
    expect(patches).toEqual([{ noticeNewSoldier: false }]);
  });
});

describe('the mission text translation', () => {
  it('toggles in the gameplay tab beside the language and patches only its own setting', async () => {
    const patches: Partial<MenuSettings>[] = [];
    const page = createSettingsPage({
      settings: {
        current: defaultSettings,
        update: async (patch) => {
          patches.push(patch);
          return true;
        },
        pinnedUiScale: null,
        effectiveUiScaleFor: (factor) => factor,
      },
      memory: { ...initialSettingsMemory(), tab: 'gameplay' },
      signal: new AbortController().signal,
    });
    document.body.append(page.el);
    page.render();
    const toggle = document.querySelector<HTMLButtonElement>('[data-settings-focus="map-text-translation"]');
    if (toggle === null) throw new Error('the map-text-translation toggle is missing');
    expect(toggle.getAttribute('aria-label')).not.toBeNull();
    // It stands under the language, before the camera section begins.
    const language = document.querySelector('[data-settings-focus^="language:"]');
    const camera = document.querySelector('.main-menu__settings-heading');
    if (language === null || camera === null) throw new Error('the language row or a heading is missing');
    const follows = (first: Element, second: Element): boolean =>
      (first.compareDocumentPosition(second) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0;
    expect(follows(language, toggle)).toBe(true);
    expect(follows(toggle, camera)).toBe(true);
    toggle.click();
    await Promise.resolve();
    // The option ships off, so the first click turns it on.
    expect(patches).toEqual([{ mapTextTranslation: true }]);
  });
});

describe('the gameplay tab sections', () => {
  it('group the scroll rows under controls, then notices, then tools and reports', () => {
    settingsTab('gameplay', false);
    const headings = [...document.querySelectorAll('.main-menu__settings-heading')];
    expect(headings).toHaveLength(3);
    const [controls, notices, tools] = headings;
    if (controls === undefined || notices === undefined || tools === undefined) {
      throw new Error('the gameplay tab lacks one of its three section headings');
    }
    const row = (focus: string): Element => {
      const el = document.querySelector(`[data-settings-focus="${focus}"]`);
      if (el === null) throw new Error(`the ${focus} row is missing`);
      return el;
    };
    const follows = (first: Element, second: Element): boolean =>
      (first.compareDocumentPosition(second) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0;
    // Controls opens the tab's scroll rows; notices begins below the last of them.
    expect(follows(controls, row('keyboard-scroll-speed'))).toBe(true);
    expect(follows(row('invert-drag-scroll'), notices)).toBe(true);
    expect(follows(notices, row('notice-new-soldier'))).toBe(true);
    expect(follows(row('notice-adult-woman'), tools)).toBe(true);
    // Tools and reports holds the debug tools, the error reports and the original game's row.
    expect(follows(tools, row('debug-tools'))).toBe(true);
    expect(follows(tools, row('auto-reports'))).toBe(true);
  });
});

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
