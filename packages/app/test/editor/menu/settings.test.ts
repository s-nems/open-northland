// @vitest-environment jsdom

import { currentLocale, defaultLocale, setActiveLocale } from '@open-northland/i18n';
import { createSettingsPage, initialSettingsMemory } from '@open-northland/world-view/settings/page';
import {
  defaultSettings,
  type MenuSettings,
  readStoredSettings,
} from '@open-northland/world-view/settings/store';
import { afterEach, describe, expect, it } from 'vitest';
import { createEditorSettings, editorSettingsSubset } from '../../../src/editor/menu/settings.js';
import { loadEditorMessages } from '../../../src/i18n/editor/index.js';

const started = currentLocale();
afterEach(() => {
  setActiveLocale(started);
  window.localStorage.clear();
});

/** The editor's settings over targets that log what reached them. */
function editorSettings() {
  const reached: string[] = [];
  const settings = createEditorSettings(
    {
      uiScale: async (scale) => {
        reached.push(`scale ${scale > 0}`);
      },
      enhancements: (next) => reached.push(`shadows ${next.softShadows}`),
      weather: (shown) => reached.push(`weather ${shown}`),
      distantDetail: (full) => reached.push(`detail ${full}`),
      graphicsChanged: () => reached.push('graphics'),
      camera: (input) => reached.push(`keys ${input.keyboardScrollSpeed} integer ${input.integerScaling}`),
    },
    'Pol note',
  );
  return { settings, reached };
}

describe('the game’s settings in the editor', () => {
  it('stores each change, hands the view at once what it takes live, and asks no new view for it', async () => {
    const { settings, reached } = editorSettings();
    await settings.store.update({ uiScaleFactor: 1.25 });
    await settings.store.update({ softShadows: false });
    await settings.store.update({ weather: false, distantDetail: true });
    await settings.store.update({ keyboardScrollSpeed: 2 });
    // The renderer's graphics are said changed once per change, so a drawing no view shows lets go.
    expect(reached).toEqual([
      'scale true',
      'shadows false',
      'graphics',
      'weather false',
      'detail true',
      'graphics',
      'keys 2 integer false',
    ]);
    expect([readStoredSettings().uiScaleFactor, settings.store.current().weather]).toEqual([1.25, false]);
    expect(settings.takeRebuild()).toBe(false);
  });

  it('asks once for a view built anew for what the view takes only so, the language with its address', async () => {
    const { settings } = editorSettings();
    await settings.store.update({ renderScale: 0.75 });
    expect([settings.takeRebuild(), settings.takeRebuild()]).toEqual([true, false]);
    const other = started === 'eng' ? 'pol' : 'eng';
    await settings.store.update({ language: other });
    // A reload keeps the language: the address names it unless it is the default.
    const named = new URL(window.location.href).searchParams.get('lang');
    expect([currentLocale(), named]).toEqual([other, other === defaultLocale() ? null : other]);
    expect(settings.takeRebuild()).toBe(true);
    // The page's note on what the editor leaves out speaks the language chosen before the view is new.
    const words = await loadEditorMessages(other);
    expect(settings.subset.note()).toBe(words.shell.menu.settingsNote);
  });
});

describe('the settings the editor’s „Przywróć domyślne” sets back', () => {
  it('are those its shown rows write, every control of both tabs driven once', async () => {
    // jsdom lacks the popover API a dropdown opens with.
    const proto = HTMLElement.prototype as Partial<Pick<HTMLElement, 'showPopover' | 'hidePopover'>>;
    proto.showPopover = () => {};
    proto.hidePopover = () => {};
    const written = new Set<string>();
    const subset = editorSettingsSubset(() => '');
    const memory = initialSettingsMemory();
    const page = createSettingsPage({
      settings: {
        current: defaultSettings,
        update: async (patch: Partial<MenuSettings>) => {
          for (const key of Object.keys(patch)) written.add(key);
          return true;
        },
        pinnedUiScale: null,
        effectiveUiScaleFor: (factor) => factor,
      },
      memory,
      signal: new AbortController().signal,
      subset,
    });
    document.body.append(page.el);
    for (const tab of subset.tabs) {
      memory.tab = tab;
      page.render();
      // The display mode's buttons ask the screen for fullscreen, which the test never touches.
      const buttons = page.el.querySelectorAll<HTMLButtonElement>(
        '.main-menu__settings-panel button:not([data-settings-focus^="display:"])',
      );
      for (const button of buttons) button.click();
      for (const input of page.el.querySelectorAll<HTMLInputElement>('.main-menu__settings-panel input')) {
        input.value = String(Number(input.max) || 1);
        input.dispatchEvent(new Event('input'));
        input.dispatchEvent(new Event('change'));
      }
    }
    await Promise.resolve();
    // The display mode is left alone, and the cursor's confinement shows in the desktop app alone:
    // neither writes here.
    const unheard = new Set(['displayMode', 'cursorConfine']);
    page.dispose();
    page.el.remove();
    delete proto.showPopover;
    delete proto.hidePopover;
    expect([...written].sort()).toEqual([...subset.restores].filter((key) => !unheard.has(key)).sort());
  });
});
