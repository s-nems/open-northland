// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { menuMapTexts } from '../../../src/entries/main-menu/map-text.js';
import { menuSettings, updateSettings } from '../../../src/entries/main-menu/settings/state.js';
import { setActiveLocale } from '../../../src/i18n/index.js';
import { mapTextTranslator } from '../../../src/map-translation/engine.js';

beforeEach(() => {
  localStorage.clear();
  setActiveLocale('eng');
});

describe('menuMapTexts', () => {
  it('stores a pick in the settings and repaints the screens that read through it', async () => {
    await updateSettings({ mapTextTranslation: true });
    const repaint = vi.fn();
    const texts = menuMapTexts(repaint);
    expect(texts.language.enabled()).toBe(true);
    expect(texts.language.choice()).toBe('auto');

    texts.language.pick('ger');
    await Promise.resolve();
    expect(menuSettings().missionBookLanguage).toBe('ger');
    expect(repaint).toHaveBeenCalled();

    // A choice that names the game's own language leaves the target alone, and still repaints.
    repaint.mockClear();
    await updateSettings({ missionBookLanguage: 'auto', language: 'ger' });
    repaint.mockClear();
    await updateSettings({ missionBookLanguage: 'ger' });
    expect(repaint).toHaveBeenCalledOnce();

    texts.dispose();
    repaint.mockClear();
    await updateSettings({ missionBookLanguage: 'original' });
    expect(repaint).not.toHaveBeenCalled();
  });

  it('releases the engine when the last screen leaves', () => {
    // A spy, not `vi.mock`: another file in the worker may have loaded the module first.
    const release = vi.spyOn(mapTextTranslator, 'release').mockImplementation(() => undefined);
    const first = menuMapTexts(() => undefined);
    const second = menuMapTexts(() => undefined);
    first.dispose();
    expect(release).not.toHaveBeenCalled();
    second.dispose();
    expect(release).toHaveBeenCalledOnce();
  });
});
