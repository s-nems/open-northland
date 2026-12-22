// @vitest-environment jsdom

import { defaultSettings } from '@open-northland/client-shell/settings/store';
import { setActiveLocale } from '@open-northland/i18n';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { menuMapTexts } from '../../../src/entries/main-menu/map-text.js';
import { menuSettings, updateSettings } from '../../../src/entries/main-menu/settings/state.js';

beforeEach(() => {
  localStorage.clear();
  setActiveLocale('eng');
});

describe('menuMapTexts', () => {
  it('stores a pick in the settings and repaints the screens that read through it', async () => {
    // The settings outlive a test file, so another one's language may still stand.
    await updateSettings({ ...defaultSettings(), mapTextTranslation: true });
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
});
