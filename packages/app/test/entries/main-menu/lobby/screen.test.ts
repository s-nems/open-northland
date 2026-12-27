// @vitest-environment jsdom

import { type MapSelectItem, mapItem } from '@open-northland/content/map-source/listing';
import { MAP_TYPE, type MapsIndexPlayerSlot } from '@open-northland/data';
import { setActiveLocale } from '@open-northland/i18n';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TINY_FINGERPRINT } from '../../../../../content/test/support/catalog-maps.js';
import { lobbyScreen } from '../../../../src/entries/main-menu/lobby/index.js';
import { initialLobbyMemory, type LobbyMemory } from '../../../../src/entries/main-menu/lobby/model.js';
import type { MountedScreen } from '../../../../src/entries/main-menu/model.js';

const VIKING = 1;
const slot = (player: number, claimable: boolean): MapsIndexPlayerSlot => ({
  player,
  type: claimable ? 'human' : 'ai',
  tribeId: VIKING,
  colorId: player,
  claimable,
  hidden: false,
  aiAllowed: true,
  noneAllowed: true,
  hasComputerControl: true,
});

function map(
  id: string,
  type: number,
  players: readonly MapsIndexPlayerSlot[],
  mode?: string,
): MapSelectItem {
  return mapItem(
    {
      id,
      name: { pol: id },
      fingerprint: TINY_FINGERPRINT,
      minimap: false,
      mapTypes: [type],
      players: [...players],
      ...(mode === undefined ? {} : { mode: { of: 'forteca', name: { pol: mode } } }),
    },
    'pol',
  );
}

const mounted: MountedScreen[] = [];
function lobby(item: MapSelectItem, memory: LobbyMemory = initialLobbyMemory()) {
  const launch = vi.fn<(search: string) => void>();
  const screen = lobbyScreen(item, vi.fn(), memory, launch, null);
  mounted.push(screen);
  document.body.append(screen.element);
  const q = (selector: string): HTMLElement => {
    const found = screen.element.querySelector<HTMLElement>(selector);
    if (found === null) throw new Error(`missing ${selector}`);
    return found;
  };
  const option = (label: string): HTMLElement => {
    const found = [...screen.element.querySelectorAll<HTMLElement>('.main-menu__dropdown-option')].find(
      ({ textContent }) => textContent?.startsWith(label),
    );
    if (found === undefined) throw new Error(`no choice ${label}`);
    return found;
  };
  const started = (): URLSearchParams => {
    q('.main-menu__lobby-start').click();
    return new URLSearchParams(launch.mock.lastCall?.[0]);
  };
  const startedAs = (): string | null => started().get('player');
  return { q, option, started, startedAs };
}

beforeEach(() => {
  setActiveLocale('pol');
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe(): void {}
      disconnect(): void {}
    },
  );
});
afterEach(() => {
  for (const screen of mounted.splice(0)) screen.dispose?.();
  document.body.replaceChildren();
  vi.unstubAllGlobals();
});

describe('the single-player lobby', () => {
  it('gives an observer back a seat of the map played, not one of a mode left behind', () => {
    const base = map('forteca', MAP_TYPE.MULTI_PLAYER_FREE, [slot(0, true), slot(1, true)]);
    const siege = map(
      'forteca_siege',
      MAP_TYPE.MULTI_PLAYER_FREE,
      [slot(0, true), slot(1, true), slot(5, true)],
      'Oblężenie',
    );
    const { q, option, startedAs } = lobby({ ...base, modes: [siege] });
    const observe = (): void => q('.main-menu__lobby-observer button').click();
    observe();
    option('Oblężenie').click();
    q('[data-focus="sit:5"]').click();
    observe();
    option('Oryginalna').click();
    observe();
    expect(startedAs()).toBe('0');
  });

  it('opens again on the mode and rules it was left with', () => {
    const seats = [slot(0, true), slot(1, true)];
    const base = map('forteca', MAP_TYPE.MULTI_PLAYER_FREE, seats);
    const siege = map('forteca_siege', MAP_TYPE.MULTI_PLAYER_FREE, seats, 'Oblężenie');
    const item = { ...base, modes: [siege] };
    const memory = initialLobbyMemory();
    lobby(item, memory).option('Oblężenie').click();
    const rules = memory.options.get('forteca');
    if (rules === undefined) throw new Error('the rules are not kept');
    rules.settlerNeeds = false;
    const again = lobby(item, memory).started();
    expect([again.get('map'), again.get('needs')]).toEqual(['forteca_siege', 'off']);
  });

  it("names a seat's dropdown by the seat and what is chosen for it", () => {
    const { q } = lobby(map('forteca', MAP_TYPE.MULTI_PLAYER_FREE, [slot(0, true), slot(1, true)]));
    expect(q('[data-focus="vacant:1"]').getAttribute('aria-label')).toBe('Wolny slot: Komputer · Trudny');
  });

  it("closes the palette of a map's own seat when the seats fold", () => {
    const { q } = lobby(map('dolina', MAP_TYPE.SINGLE_PLAYER_FREE, [slot(0, true), slot(1, false)]));
    q('.main-menu__lobby-tribes').click();
    q('[data-focus="chip:1"]').click();
    q('.main-menu__lobby-tribes').click();
    const escaped = vi.fn();
    window.addEventListener('keydown', escaped, { once: true });
    document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(escaped).toHaveBeenCalledOnce();
  });
});
