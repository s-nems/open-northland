// @vitest-environment jsdom

import type { MapSource } from '@open-northland/content/map-source/index';
import * as sources from '@open-northland/content/map-source/index';
import type { MapSelectItem } from '@open-northland/content/map-source/listing';
import type { MapsIndexEntry, MapTraits } from '@open-northland/data';
import { setActiveLocale } from '@open-northland/i18n';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TINY_FINGERPRINT } from '../../../../../content/test/support/catalog-maps.js';
import { initialMapSelectMemory } from '../../../../src/entries/main-menu/map-select/model.js';
import { mapPicker, type RankedPool } from '../../../../src/entries/main-menu/map-select/picker.js';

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
async function picker(onEdit?: (item: MapSelectItem) => void, selectedId: string | null = null) {
  const played = vi.fn();
  const view = mapPicker({
    memory: { ...initialMapSelectMemory('all'), selectedId },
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
  const edit = view.body.querySelector<HTMLButtonElement>('.main-menu__map-edit');
  const play = view.body.querySelector<HTMLButtonElement>('.main-menu__map-play');
  if (edit === null || play === null) throw new Error('the card has no buttons');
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
});

it('shows a map remembered by its mode as the base map it lists under', async () => {
  const entry = source('siege', 'Oblężenie').entry;
  const mode = { of: 'wyspa', name: { pol: 'Oblężenie' } };
  listed.sources = [
    source('alfa', 'Alfa'),
    source('wyspa', 'Wyspa'),
    source('siege', '', { entry: { ...entry, mode } }),
  ];
  const { row } = await picker(undefined, 'siege');
  expect(row('Wyspa').classList.contains('is-selected')).toBe(true);
});

describe('the label filters of the map list', () => {
  const shownTitles = (body: HTMLElement) =>
    [...body.querySelectorAll('.main-menu__map-row-title')].map((title) => title.textContent);

  const labelledAs = (id: string, title: string, traits: MapTraits): MapSource => {
    const map = source(id, title);
    return { ...map, entry: { ...map.entry, traits } };
  };
  const shownFacets = (body: HTMLElement) =>
    [...body.querySelectorAll<HTMLElement>('.main-menu__facet')].filter(({ hidden }) => !hidden);
  const optionOf = (body: HTMLElement, label: string): HTMLButtonElement => {
    const found = [...body.querySelectorAll<HTMLButtonElement>('.main-menu__facet-option')].find(
      (option) => text(option.querySelector('.main-menu__facet-text')) === label,
    );
    if (found === undefined) throw new Error(`no value ${label}`);
    return found;
  };

  it('offers the labels some map carries, and lists the maps of every picked value until cleared', async () => {
    listed.sources = [
      source('wyspa', 'Wyspa'),
      labelledAs('wojna', 'Wojna', { style: 'military', year: 2012 }),
      labelledAs('targ', 'Targ', { style: 'economic' }),
    ];
    const { view } = await picker();
    expect(shownFacets(view.body).map((facet) => facet.getAttribute('aria-label'))).toEqual(['Typ']);
    optionOf(view.body, 'militarna').click();
    expect(shownTitles(view.body)).toEqual(['Wojna']);
    optionOf(view.body, 'ekonomiczna').click();
    expect(shownTitles(view.body)).toEqual(['Targ', 'Wojna']);
    const clear = view.body.querySelector<HTMLButtonElement>('.main-menu__map-clear');
    clear?.click();
    expect(clear?.hidden).toBe(true);
    expect(shownTitles(view.body)).toEqual(['Targ', 'Wojna', 'Wyspa']);
  });

  it('keeps the focus on the value just picked and turns off one that would leave no map', async () => {
    listed.sources = [
      labelledAs('wojna', 'Wojna', { style: 'military', resources: 'low' }),
      labelledAs('targ', 'Targ', { style: 'economic', resources: 'high' }),
    ];
    const { view } = await picker();
    const military = optionOf(view.body, 'militarna');
    military.focus();
    military.click();
    expect(document.activeElement).toBe(military);
    const off = (label: string) => optionOf(view.body, label).getAttribute('aria-disabled');
    expect([off('dużo'), off('mało')]).toEqual(['true', 'false']);
    optionOf(view.body, 'dużo').click();
    expect(shownTitles(view.body)).toEqual(['Wojna']);
  });

  it('shows no filter bar over maps nobody labelled', async () => {
    const { view } = await picker();
    expect(view.body.querySelector<HTMLElement>('.main-menu__map-filters')?.hidden).toBe(true);
  });
});

describe('the ranked maps', () => {
  /** The picker on its ranked tab, whose maps the server answers with one after another. */
  async function rankedTab(...answers: readonly RankedPool[]) {
    const rankedPool = vi.fn<() => Promise<RankedPool>>();
    for (const answer of answers) rankedPool.mockResolvedValueOnce(answer);
    const view = mapPicker({
      memory: initialMapSelectMemory('free'),
      listing: 'single',
      tabs: [
        { kind: 'filter', filter: 'free' },
        { kind: 'filter', filter: 'ranked' },
      ],
      rankedPool,
      primaryLabel: () => 'Dalej',
      onPrimary: () => undefined,
    });
    document.body.append(view.body);
    await vi.waitFor(() => expect(view.body.querySelector('.main-menu__map-row')).not.toBeNull());
    expect(rankedPool).not.toHaveBeenCalled();
    const open = () => view.tabs.querySelectorAll('button')[1]?.click();
    const titles = () => [...view.body.querySelectorAll('.main-menu__map-row-title')].map(text);
    const empty = () => text(view.body.querySelector('.main-menu__map-empty'));
    return { open, titles, empty, rankedPool };
  }

  it('lists the maps the server names in its order, a mode among them on its own', async () => {
    const siege = source('siege', '').entry;
    listed.sources = [
      source('alfa', 'Alfa'),
      source('wyspa', 'Wyspa'),
      source('zatoka', 'Zatoka'),
      source('siege', '', { entry: { ...siege, mode: { of: 'alfa', name: { pol: 'Oblężenie' } } } }),
    ];
    const { open, titles, rankedPool } = await rankedTab({
      kind: 'maps',
      ids: ['zatoka', 'siege', 'not_installed', 'alfa'],
    });
    open();
    await vi.waitFor(() => expect(titles()).toHaveLength(3));
    expect([titles()[0], titles()[2]]).toEqual(['Zatoka', 'Alfa']);
    open();
    expect(rankedPool).toHaveBeenCalledTimes(1);
  });

  it('says why there are none and asks again when the tab is chosen again', async () => {
    const { open, titles, empty } = await rankedTab(
      { kind: 'none', why: 'no answer' },
      { kind: 'maps', ids: ['wyspa'] },
    );
    open();
    await vi.waitFor(() => expect(empty()).toBe('no answer'));
    open();
    await vi.waitFor(() => expect(titles()).toEqual(['Wyspa']));
  });
});
