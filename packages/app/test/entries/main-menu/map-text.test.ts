// @vitest-environment jsdom
import type { MapsIndexEntry } from '@open-northland/data';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createMapDetailsCard } from '../../../src/entries/main-menu/map-select/card.js';
import { mapItem } from '../../../src/entries/main-menu/map-select/model.js';
import { menuMapTextReader } from '../../../src/entries/main-menu/map-text.js';
import { updateSettings } from '../../../src/entries/main-menu/settings/state.js';
import { messages, setActiveLocale } from '../../../src/i18n/index.js';
import { TINY_FINGERPRINT } from '../../support/catalog-maps.js';

// The language-menu wiring does not need a device translation engine.
vi.mock('../../../src/i18n/translate/service.js', () => ({
  sharedMapTextTranslator: () => ({ translate: async (texts: readonly string[]) => texts }),
  shutdownSharedMapTextTranslator: () => undefined,
}));

function entry(): MapsIndexEntry {
  return {
    id: 'mission-map',
    name: { eng: 'Mission map' },
    description: { eng: 'A mission description' },
    fingerprint: TINY_FINGERPRINT,
    picture: false,
    minimap: false,
  };
}

beforeEach(() => {
  localStorage.clear();
  setActiveLocale('eng');
});

describe('map-selection translation control', () => {
  it('is visible, writes the shared choice, and safely refreshes on a target change', async () => {
    // The control gates on the map-text-translation option, so the test reads it on.
    await updateSettings({ mapTextTranslation: true });
    const item = mapItem(entry());
    let card: ReturnType<typeof createMapDetailsCard> | undefined;
    // The real picker re-renders synchronously when the target language changes.
    const mapText = menuMapTextReader(() => {
      card?.show(item);
    });
    card = createMapDetailsCard({
      translateText: mapText.text,
      translateTarget: mapText.translateChoice,
      onTranslateTarget: mapText.setTranslateChoice,
      translateEnabled: mapText.enabled,
    });
    card.show(item);

    const button = card.root.querySelector<HTMLButtonElement>('.main-menu__map-translate');
    const menu = card.root.querySelector<HTMLElement>('.main-menu__map-translate-menu');
    expect(button?.hidden).toBe(false);
    expect(menu?.hidden).toBe(true);

    button?.click();
    const german = menu?.querySelector<HTMLButtonElement>('[data-translate-choice="ger"]');
    expect(german).not.toBeNull();
    german?.click();

    expect(mapText.translateChoice()).toBe('ger');
    expect(messages().mainMenu.settings.languageNames.ger).toBeTruthy();

    card.show(mapItem(entry()));
    button?.click();
    expect(menu?.querySelector('[data-translate-choice="ger"]')?.getAttribute('aria-checked')).toBe('true');

    card.dispose();
    mapText.dispose();
  });
});
