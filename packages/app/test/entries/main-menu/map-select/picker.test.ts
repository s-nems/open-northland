// @vitest-environment jsdom

import type { MapSource } from '@open-northland/content/map-source/index';
import * as sources from '@open-northland/content/map-source/index';
import type { MapSelectItem } from '@open-northland/content/map-source/listing';
import type { MapsIndexEntry } from '@open-northland/data';
import { setActiveLocale } from '@open-northland/i18n';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TINY_FINGERPRINT } from '../../../../../content/test/support/catalog-maps.js';
import { initialMapSelectMemory } from '../../../../src/entries/main-menu/map-select/model.js';
import { mapPicker } from '../../../../src/entries/main-menu/map-select/picker.js';
import { updateSettings } from '../../../../src/entries/main-menu/settings/state.js';
import { mapTextTranslator } from '../../../../src/map-translation/engine.js';

/** The sources the picker lists. A spy, not `vi.mock`: another file may have loaded the module first. */
const listed = { sources: [] as MapSource[] };

const UNIT_LESS = {
  stage: 'playable',
  refusals: [{ reason: 'playable.personSeatWithoutUnit', params: { seat: 3 } }],
  omitted: 0,
} as const;

function source(id: string, title: string, extra: Partial<MapSource> = {}): MapSource {
  const entry: MapsIndexEntry = {
    id,
    name: { pol: title },
    fingerprint: TINY_FINGERPRINT,
    minimap: false,
    players: [
      {
        player: 3,
        type: 'human',
        tribeId: 1,
        colorId: 2,
        name: { pol: 'Kupcy z południa' },
        claimable: true,
        hidden: false,
        aiAllowed: true,
        noneAllowed: false,
        hasComputerControl: false,
      },
    ],
  };
  return { entry, stale: false, fetch: fetch, ...extra };
}

/** The picker over the listed sources once they are drawn, with what its buttons were asked for. */
async function picker(onEdit?: (item: MapSelectItem) => void) {
  const played = vi.fn();
  const view = mapPicker({
    memory: initialMapSelectMemory('all'),
    listing: 'single',
    tabs: [],
    primaryLabel: () => 'Dalej',
    onPrimary: played,
    ...(onEdit === undefined ? {} : { onEdit }),
  });
  document.body.append(view.body);
  await vi.waitFor(() => expect(view.body.querySelector('.main-menu__map-row')).not.toBeNull());
  const rows = [...view.body.querySelectorAll<HTMLButtonElement>('.main-menu__map-row')];
  const row = (title: string): HTMLButtonElement => {
    const found = rows.find((item) => item.querySelector('.main-menu__map-row-title')?.textContent === title);
    if (found === undefined) throw new Error(`no row ${title}`);
    return found;
  };
  const [edit, play] = [...view.body.querySelectorAll<HTMLButtonElement>('.main-menu__map-actions button')];
  if (edit === undefined || play === undefined) throw new Error('the card has no buttons');
  return { view, row, edit, play, played };
}

const text = (element: Element | null | undefined): string => element?.textContent ?? '';

/** jsdom lays nothing out, so no list ever resizes. */
class NoResizes {
  observe(): void {}
  disconnect(): void {}
}

beforeEach(() => {
  vi.stubGlobal('ResizeObserver', NoResizes);
  vi.spyOn(sources, 'listedMapSources').mockImplementation(async () => listed.sources);
  setActiveLocale('pol');
  listed.sources = [
    source('wyspa', 'Wyspa'),
    source('mine', 'Moja', { editor: true }),
    source('draft', 'Szkic', { editor: true, refused: { kind: 'draft', stage: UNIT_LESS } }),
    source('later', 'Zatoka', { editor: true, refused: { kind: 'newer', release: '0.9.0' } }),
  ];
});
afterEach(() => {
  document.body.replaceChildren();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('the map list with maps of the editor', () => {
  it("tags the author's maps and says on a refused row why the game will not load it", async () => {
    const { row } = await picker();
    expect(text(row('Wyspa').querySelector('.main-menu__map-row-name'))).toBe('Wyspa');
    expect(text(row('Moja').querySelector('.main-menu__map-row-name'))).toBe('MojaZ edytora');
    expect(row('Moja').classList.contains('is-refused')).toBe(false);
    expect(text(row('Szkic').querySelector('.main-menu__map-row-name'))).toBe('SzkicZ edytorawersja robocza');
    expect(row('Szkic').classList.contains('is-refused')).toBe(true);
    expect(row('Szkic').title).toBe(
      'Gracz „Kupcy z południa” (w edytorze: gracz 3) nie ma żadnej jednostki.',
    );
    expect(text(row('Szkic').querySelector('.main-menu__map-row-reason'))).toBe(
      'Gracz „Kupcy z południa” (w edytorze: gracz 3) nie ma żadnej jednostki.',
    );
    expect(text(row('Zatoka').querySelector('.main-menu__map-row-name'))).toBe(
      'ZatokaZ edytoraz nowszej wersji gry',
    );
    expect(text(row('Zatoka').querySelector('.main-menu__map-row-reason'))).toBe(
      'Zrobiona w wersji 0.9.0. Zaktualizuj grę, żeby na niej zagrać.',
    );
  });

  it('offers a draft to the editor and never to play, and a newer map to neither', async () => {
    const edited = vi.fn();
    const { view, row, edit, play, played } = await picker(edited);
    row('Szkic').click();
    expect([play.disabled, edit.hidden]).toEqual([true, false]);
    expect(text(view.body.querySelector('.main-menu__map-refusal'))).toBe(
      'Gra nie wczyta tej mapy. Gracz „Kupcy z południa” (w edytorze: gracz 3) nie ma żadnej jednostki. To wersja robocza z edytora map: popraw ją tam, a wróci na listę jako zwykła mapa.',
    );
    play.click();
    edit.click();
    expect(played).not.toHaveBeenCalled();
    expect(edited).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ id: 'draft' }));
    row('Zatoka').click();
    expect([play.disabled, edit.hidden]).toEqual([true, true]);
    row('Moja').click();
    expect([play.disabled, edit.hidden]).toEqual([false, true]);
    play.click();
    expect(played).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ id: 'mine' }));
  });

  it('offers no editor in a list that was given none, as a room picks', async () => {
    const { row, edit, play } = await picker();
    row('Szkic').click();
    expect([play.disabled, edit.hidden]).toEqual([true, true]);
  });
});

describe('the details card with the map text translation', () => {
  function harbor(): MapSource {
    return {
      entry: {
        id: 'harbor-map',
        name: { eng: 'Harbor map' },
        description: { pol: 'Wybrzeże pełne przygód.' },
        fingerprint: TINY_FINGERPRINT,
        minimap: false,
      },
      stale: false,
      fetch: () => Promise.reject(new Error('No map files in this test')),
    };
  }

  /** The picker over the harbour map alone, once its row is drawn. */
  async function harborPicker() {
    const view = mapPicker({
      memory: initialMapSelectMemory('all'),
      listing: 'single',
      tabs: [{ kind: 'filter', filter: 'all' }],
      primaryLabel: () => 'Start',
      onPrimary: () => undefined,
    });
    document.body.append(view.body);
    await vi.waitFor(() => expect(view.body.querySelector('.main-menu__map-row')).not.toBeNull());
    return view;
  }

  beforeEach(() => {
    localStorage.clear();
    setActiveLocale('eng');
    listed.sources = [harbor()];
    // The wiring needs no engine. Spies, not `vi.mock`: another file may have loaded the module first.
    vi.spyOn(mapTextTranslator, 'translate').mockImplementation(async (texts) => texts);
    vi.spyOn(mapTextTranslator, 'release').mockImplementation(() => undefined);
    // jsdom lays nothing out, so it has no scrolling to do.
    Element.prototype.scrollIntoView = () => undefined;
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('repaints the details card when a translation lands, keeping the list and its focus', async () => {
    const picker = await harborPicker();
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

    picker.dispose();
  });

  it('keeps the translate icon hidden while the option is off, from the first paint on', async () => {
    await updateSettings({ mapTextTranslation: false });
    const picker = await harborPicker();

    // Off really means off: the icon hides before any map is read, and picking a row does not bring
    // it back.
    const languageMenu = picker.body.querySelector<HTMLElement>('.main-menu__map-translate');
    expect(languageMenu).not.toBeNull();
    expect(languageMenu?.hidden).toBe(true);
    const row = picker.body.querySelector<HTMLButtonElement>('.main-menu__map-row');
    if (row === null) throw new Error('the picker list is empty');
    row.click();
    expect(languageMenu?.hidden).toBe(true);

    // Turning the option on brings the icon back without a remount.
    await updateSettings({ mapTextTranslation: true });
    await new Promise((resolve) => setTimeout(resolve, 0));
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(languageMenu?.hidden).toBe(false);

    picker.dispose();
  });
});
