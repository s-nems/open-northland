// @vitest-environment jsdom
import type { MapsIndexEntry } from '@open-northland/data';
import { beforeEach, expect, it, vi } from 'vitest';
import type { MapSource } from '../../../../src/content/map-source/index.js';
import * as mapSources from '../../../../src/content/map-source/index.js';
import { initialMapSelectMemory } from '../../../../src/entries/main-menu/map-select/model.js';
import { mapPicker } from '../../../../src/entries/main-menu/map-select/picker.js';
import { updateSettings } from '../../../../src/entries/main-menu/settings/state.js';
import { setActiveLocale } from '../../../../src/i18n/index.js';
import { TINY_FINGERPRINT } from '../../../support/catalog-maps.js';

// The language-menu wiring does not need a device translation engine.
vi.mock('../../../../src/i18n/translate/service.js', () => ({
  sharedMapTextTranslator: () => ({ translate: async (texts: readonly string[]) => texts }),
  shutdownSharedMapTextTranslator: () => undefined,
}));

function entry(): MapsIndexEntry {
  return {
    id: 'harbor-map',
    name: { eng: 'Harbor map' },
    description: { pol: 'Wybrzeże pełne przygód.' },
    fingerprint: TINY_FINGERPRINT,
    picture: false,
    minimap: false,
  };
}

function source(): MapSource {
  return {
    entry: entry(),
    stale: false,
    fetch: () => Promise.reject(new Error('No map files in this test')),
  };
}

beforeEach(() => {
  // jsdom lays nothing out and ships neither observer nor font set.
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe(): void {}
      disconnect(): void {}
    },
  );
  localStorage.clear();
  setActiveLocale('eng');
  // jsdom lays nothing out, so it has no scrolling to do.
  Element.prototype.scrollIntoView = () => undefined;
});

it('repaints the details card when a translation lands, keeping the list and its focus', async () => {
  // A spy, not `vi.mock`: another file in the worker may have loaded the module first.
  vi.spyOn(mapSources, 'playableMapSources').mockResolvedValue([source()]);
  const picker = mapPicker({
    memory: initialMapSelectMemory('all'),
    listing: 'single',
    tabs: [{ kind: 'filter', filter: 'all' }],
    primaryLabel: () => 'Start',
    onPrimary: () => undefined,
  });
  document.body.append(picker.body);
  await Promise.resolve(); // the sources land and the list builds

  const row = picker.body.querySelector<HTMLButtonElement>('.main-menu__map-row');
  if (row === null) throw new Error('the picker list is empty');
  row.click();
  expect(row.classList.contains('is-selected')).toBe(true);
  row.focus();

  // The card reads the description through the translator; its batch lands a microtask later and
  // the reader notifies, which must repaint the card alone.
  await new Promise((resolve) => setTimeout(resolve, 0));
  await new Promise((resolve) => setTimeout(resolve, 0));

  const rowAfter = picker.body.querySelector<HTMLButtonElement>('.main-menu__map-row');
  expect(rowAfter).toBe(row); // the list was not rebuilt
  expect(row.isConnected).toBe(true);
  expect(document.activeElement).toBe(row); // the keyboard focus stayed on the selected row
  const description = picker.body.querySelector<HTMLElement>('.main-menu__map-desc');
  expect(description?.textContent).toBe('Wybrzeże pełne przygód.');

  picker.dispose(); // drops the card and its reader; the owner detaches the element itself
});

it('keeps the translate icon hidden while the option is off, from the first paint on', async () => {
  vi.spyOn(mapSources, 'playableMapSources').mockResolvedValue([source()]);
  await updateSettings({ mapTextTranslation: false });
  const picker = mapPicker({
    memory: initialMapSelectMemory('all'),
    listing: 'single',
    tabs: [{ kind: 'filter', filter: 'all' }],
    primaryLabel: () => 'Start',
    onPrimary: () => undefined,
  });
  document.body.append(picker.body);
  await Promise.resolve(); // the sources land and the list builds

  // Off really means off: the icon hides before any map is read, and picking a row does not bring
  // it back.
  const translateButton = picker.body.querySelector<HTMLButtonElement>('.main-menu__map-translate');
  expect(translateButton).not.toBeNull();
  expect(translateButton?.hidden).toBe(true);
  const row = picker.body.querySelector<HTMLButtonElement>('.main-menu__map-row');
  if (row === null) throw new Error('the picker list is empty');
  row.click();
  expect(translateButton?.hidden).toBe(true);

  // Turning the option on brings the icon back without a remount.
  await updateSettings({ mapTextTranslation: true });
  await new Promise((resolve) => setTimeout(resolve, 0));
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(translateButton?.hidden).toBe(false);

  picker.dispose();
});
