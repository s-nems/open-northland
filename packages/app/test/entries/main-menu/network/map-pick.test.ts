// @vitest-environment jsdom

import type { MapSource } from '@open-northland/content/map-source/index';
import * as mapSources from '@open-northland/content/map-source/index';
import { mapItem } from '@open-northland/content/map-source/listing';
import type { MapsIndexEntry, MapsIndexPlayerSlot } from '@open-northland/data';
import { formatMessage, messages } from '@open-northland/i18n';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { TINY_FINGERPRINT } from '../../../../../content/test/support/catalog-maps.js';
import { initialMapSelectMemory } from '../../../../src/entries/main-menu/map-select/model.js';
import { openingMaps, roomMapPick } from '../../../../src/entries/main-menu/network/map-pick.js';

const seat = (player: number): MapsIndexPlayerSlot => ({
  player,
  type: 'human',
  tribeId: 1,
  colorId: player,
  claimable: true,
  hidden: false,
  aiAllowed: true,
  noneAllowed: true,
  hasComputerControl: false,
});
function entry(id: string, extra: Partial<MapsIndexEntry> = {}): MapsIndexEntry {
  return {
    id,
    name: { eng: id },
    fingerprint: TINY_FINGERPRINT,
    minimap: false,
    players: [seat(0), seat(1)],
    ...extra,
  };
}
const draft = (id: string) => ({
  ...mapItem(entry(id)),
  refused: { kind: 'newer', release: '0.9.0' } as const,
});

it('opens a room on the map its creator last hosted, a mode too, else on the first one for two', () => {
  const mode = mapItem(entry('fort_hard', { mode: { of: 'fort', name: { eng: 'Hard' } } }));
  const maps = [draft('a'), mapItem(entry('b', { players: [seat(0)] })), mapItem(entry('fort')), mode];
  expect(openingMaps(maps, 'fort_hard')).toEqual(['fort_hard', 'fort', 'b']);
  // One removed since, or one the game will not play.
  for (const gone of ['gone', 'a', null]) expect(openingMaps(maps, gone)).toEqual(['fort', 'b']);
  expect(openingMaps([draft('a')], 'a')).toEqual([]);
});

/** jsdom lays nothing out, so no list ever resizes. */
class NoResizes {
  observe(): void {}
  disconnect(): void {}
}

beforeEach(() => {
  vi.stubGlobal('ResizeObserver', NoResizes);
  Element.prototype.scrollIntoView ??= () => undefined;
  const source = (listed: MapsIndexEntry): MapSource => ({
    entry: listed,
    stale: false,
    fetch: () => Promise.reject(new Error('No map files in this test')),
  });
  // A spy, not `vi.mock`: another file in the worker may have loaded the module first.
  vi.spyOn(mapSources, 'listedMapSources').mockResolvedValue([
    source(entry('arena')),
    source(entry('fortress')),
    source(entry('fortress_ragnarok', { mode: { of: 'fortress', name: { eng: 'Ragnarok' } } })),
  ]);
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  document.body.replaceChildren();
});

it("opens on the room's own map and mode, and chooses the mode picked on a map", async () => {
  const onChoose = vi.fn();
  const pick = roomMapPick({
    memory: initialMapSelectMemory('all'),
    sources: document.createElement('div'),
    current: 'fortress_ragnarok',
    seated: 0,
    onChoose,
    onBack: vi.fn(),
  });
  document.body.append(pick.element);
  const selected = () => pick.element.querySelector('.main-menu__map-row.is-selected');
  await vi.waitFor(() => expect(selected()?.textContent).toContain('fortress'));
  const choose = pick.element.querySelector<HTMLButtonElement>(
    '.main-menu__map-actions .main-menu__primary:last-child',
  );
  const chosen = (): unknown => {
    onChoose.mockClear();
    choose?.click();
    return onChoose.mock.calls[0]?.[0].id;
  };
  expect(chosen()).toBe('fortress_ragnarok');
  // Another map leaves the mode behind; back on its own the room's is picked again.
  const rows = [...pick.element.querySelectorAll<HTMLButtonElement>('.main-menu__map-row')];
  rows.find((row) => row.textContent?.includes('arena'))?.click();
  expect(chosen()).toBe('arena');
  const modes = () => [
    ...pick.element.querySelectorAll<HTMLElement>('.main-menu__map-choices [role="option"]'),
  ];
  expect(modes()).toEqual([]);
  rows.find((row) => row.textContent?.includes('fortress'))?.click();
  modes()[0]?.click();
  expect(chosen()).toBe('fortress');
  pick.dispose();
});

it('tells what a change means for the people in the room: getting ready again, or no seat for some', async () => {
  const copy = messages().network;
  const seats = entry('arena').players?.filter((slot) => slot.claimable && !slot.hidden).length ?? 0;
  const hintFor = async (seated: number): Promise<string | null | undefined> => {
    const pick = roomMapPick({
      memory: initialMapSelectMemory('all'),
      sources: document.createElement('div'),
      current: 'arena',
      seated,
      onChoose: vi.fn(),
      onBack: vi.fn(),
    });
    document.body.replaceChildren(pick.element);
    await vi.waitFor(() =>
      expect(pick.element.querySelector('.main-menu__map-row.is-selected')).not.toBeNull(),
    );
    const hint = pick.element.querySelector('.main-menu__map-choices .network-menu__hint')?.textContent;
    pick.dispose();
    return hint;
  };
  expect(await hintFor(0)).toBeUndefined();
  expect(await hintFor(seats)).toBe(copy.readyAgain);
  expect(await hintFor(seats + 1)).toBe(formatMessage(copy.tooFewSeats.one, { count: 1 }));
});
