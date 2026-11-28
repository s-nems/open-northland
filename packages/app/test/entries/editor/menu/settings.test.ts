// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { createEditorSettings } from '../../../../src/entries/editor/menu/settings.js';
import { currentLocale, defaultLocale, setActiveLocale } from '../../../../src/i18n/index.js';
import { readStoredSettings } from '../../../../src/view/settings/store.js';

const started = currentLocale();
afterEach(() => {
  setActiveLocale(started);
  window.localStorage.clear();
});

/** The editor's settings over targets that log what reached them. */
function editorSettings() {
  const reached: string[] = [];
  const settings = createEditorSettings({
    uiScale: async (scale) => {
      reached.push(`scale ${scale > 0}`);
    },
    enhancements: (next) => reached.push(`shadows ${next.softShadows}`),
    weather: (shown) => reached.push(`weather ${shown}`),
    distantDetail: (full) => reached.push(`detail ${full}`),
    camera: (input) => reached.push(`keys ${input.keyboardScrollSpeed} integer ${input.integerScaling}`),
  });
  return { settings, reached };
}

describe('the game’s settings in the editor', () => {
  it('stores each change, hands the view at once what it takes live, and asks no new view for it', async () => {
    const { settings, reached } = editorSettings();
    await settings.store.update({ uiScaleFactor: 1.25 });
    await settings.store.update({ softShadows: false });
    await settings.store.update({ weather: false, distantDetail: true });
    await settings.store.update({ keyboardScrollSpeed: 2 });
    expect(reached).toEqual([
      'scale true',
      'shadows false',
      'weather false',
      'detail true',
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
  });
});
