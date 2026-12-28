// @vitest-environment jsdom

import type { MapSource } from '@open-northland/content/map-source/index';
import * as sources from '@open-northland/content/map-source/index';
import type { MapSelectItem } from '@open-northland/content/map-source/listing';
import type { MapsIndexEntry, MapTraits } from '@open-northland/data';
import { setActiveLocale } from '@open-northland/i18n';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TINY_FINGERPRINT } from '../../../../../content/test/support/catalog-maps.js';
import { initialMapSelectMemory } from '../../../../src/entries/main-menu/map-select/model.js';
import { mapPicker } from '../../../../src/entries/main-menu/map-select/picker.js';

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
  /** An answer of the server that comes when the test says so. */
  const lateAnswer = () => {
    let resolve: (ids: readonly string[]) => void = () => undefined;
    const promise = new Promise<readonly string[]>((settle) => {
      resolve = settle;
    });
    return { promise, resolve: (ids: readonly string[]) => resolve(ids) };
  };
  const marked = (body: HTMLElement) =>
    [...body.querySelectorAll('.main-menu__map-row')]
      .filter((row) => row.querySelector('.main-menu__ranked-mark') !== null)
      .map((row) => text(row.querySelector('.main-menu__map-row-title')));
  const titles = (body: HTMLElement) => [...body.querySelectorAll('.main-menu__map-row-title')].map(text);
  const show = (
    ids: readonly string[] | null | Promise<readonly string[] | null>,
    memory = initialMapSelectMemory('all'),
  ) => {
    const view = mapPicker({
      memory,
      listing: 'single',
      tabs: [],
      rankedPool: async () => ids,
      primaryLabel: () => 'Dalej',
      onPrimary: () => undefined,
    });
    document.body.append(view.body);
    return view.body;
  };

  it('marks the maps the server names, one with a named mode too, and filters by them', async () => {
    const siege = source('siege', '').entry;
    listed.sources = [
      source('alfa', 'Alfa'),
      source('wyspa', 'Wyspa'),
      source('zatoka', 'Zatoka'),
      source('siege', '', { entry: { ...siege, mode: { of: 'alfa', name: { pol: 'Oblężenie' } } } }),
    ];
    const body = show(['zatoka', 'siege', 'not_installed']);
    await vi.waitFor(() => expect(marked(body)).toEqual(['Alfa', 'Zatoka']));
    expect(titles(body)).toEqual(['Alfa', 'Wyspa', 'Zatoka']);
    const filter = [...body.querySelectorAll<HTMLButtonElement>('.main-menu__facet-option')].find(
      (button) => text(button.querySelector('.main-menu__facet-text')) === 'Mapy rankingowe',
    );
    filter?.click();
    expect(titles(body)).toEqual(['Alfa', 'Zatoka']);
  });

  it('marks the rows when the answer comes after them, the selection and the focus as they were', async () => {
    const answer = lateAnswer();
    const body = show(answer.promise);
    await vi.waitFor(() => expect(titles(body)).toHaveLength(4));
    const row = () =>
      [...body.querySelectorAll<HTMLButtonElement>('.main-menu__map-row')].find((each) =>
        text(each).includes('Wyspa'),
      );
    row()?.click();
    row()?.focus();
    answer.resolve(['wyspa']);
    await vi.waitFor(() => expect(marked(body)).toEqual(['Wyspa']));
    expect(row()?.classList.contains('is-selected')).toBe(true);
    expect(document.activeElement).toBe(row());
    expect(text(body.querySelector('.main-menu__map-tags'))).toBe('Mapa rankingowa');
  });

  it('marks the rows of a second visit though the first one was answered meanwhile', async () => {
    const memory = initialMapSelectMemory('all');
    const [first, second] = [lateAnswer(), lateAnswer()];
    show(first.promise, memory).remove();
    const body = show(second.promise, memory);
    await vi.waitFor(() => expect(titles(body)).toHaveLength(4));
    first.resolve(['wyspa']);
    await vi.waitFor(() => expect(memory.rankedIds).toEqual(['wyspa']));
    second.resolve(['wyspa']);
    await vi.waitFor(() => expect(marked(body)).toEqual(['Wyspa']));
  });

  it('lists every map unmarked and offers no filter without an answer', async () => {
    const body = show(null);
    await vi.waitFor(() => expect(titles(body)).toHaveLength(4));
    expect(marked(body)).toEqual([]);
    expect(text(body)).not.toContain('Mapy rankingowe');
  });
});
