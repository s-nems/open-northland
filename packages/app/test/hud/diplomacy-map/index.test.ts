// @vitest-environment jsdom
import type { UiCue } from '@open-northland/audio';
import { terrainWorldBounds } from '@open-northland/render';
import { fx, type WorldSnapshot } from '@open-northland/sim';
import { overviewLayout } from '@open-northland/world-view/minimap/model';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { type Ent, snapshotOf } from '../../../../world/test/support/snapshot.js';
import { createDiplomacyMap } from '../../../src/hud/diplomacy-map/index.js';
import type { DiplomacyMapNation } from '../../../src/hud/diplomacy-map/labels.js';

const MAP_CELLS = 64;
const SCREEN_W = 1280;
const SCREEN_H = 720;
const UI_SCALE = 2;
const BOUNDS = terrainWorldBounds(MAP_CELLS, MAP_CELLS);
const WHOLE_MAP = overviewLayout(BOUNDS, SCREEN_H, UI_SCALE, SCREEN_W);
/** The map's wall-clock pace between two reads of who stands where. */
const READ_INTERVAL_MS = 1000;
/** An even row, which the raster's stagger leaves unshifted, near the middle of the map. */
const MID = 32;

const VIEWER = 0;
const ALLY = 1;
const FOE = 2;

const OWN_NATION: DiplomacyMapNation = {
  player: VIEWER,
  name: 'Vikings',
  colour: 0x112233,
  own: true,
  hasPage: false,
};
const ALLY_NATION: DiplomacyMapNation = {
  player: ALLY,
  name: 'Forest folk',
  colour: 0x445566,
  own: false,
  hasPage: true,
  relation: { towardYou: 'friend', yourStance: 'enemy' },
};

const owned = (player: number, col: number, row: number) => ({
  Owner: { player },
  Position: { x: fx.fromInt(col), y: fx.fromInt(row) },
});
const hut = (id: number, player: number, col: number, row: number): Ent => ({
  id,
  components: { Building: {}, ...owned(player, col, row) },
});

afterEach(() => document.body.replaceChildren());

function mount(startNations: readonly DiplomacyMapNation[], startWorld: readonly Ent[] = []) {
  const overviewHost = document.createElement('div');
  document.body.append(overviewHost);
  const world = { nations: startNations, snapshot: snapshotOf(startWorld) };
  const state = { layout: WHOLE_MAP, clock: 0, unavailable: false };
  const minimap = {
    setOverview: vi.fn<(open: boolean) => void>(),
    placement: () => ({ layout: state.layout, bounds: BOUNDS }),
    focusOverviewButton: vi.fn<() => void>(),
    closeOverviewFilters: () => false,
    overviewHost,
    overviewCanvas: document.createElement('canvas'),
  };
  const nations = vi.fn(() => world.nations);
  const snapshot = vi.fn((): WorldSnapshot => world.snapshot);
  const onNation = vi.fn<(player: number) => void>();
  const onHold = vi.fn<(held: boolean) => void>();
  const onOpenDiplomacy = vi.fn<() => void>();
  const cue = vi.fn<(cue: UiCue) => void>();
  const map = createDiplomacyMap({
    minimap,
    nations,
    snapshot,
    fog: () => null,
    memory: undefined,
    paintEmblem: () => false,
    uiScale: () => UI_SCALE,
    unavailable: () => state.unavailable,
    onNation,
    onHold,
    onOpenDiplomacy,
    cue,
    now: () => state.clock,
  });
  const all = <T extends HTMLElement>(selector: string): T[] => [
    ...overviewHost.querySelectorAll<T>(selector),
  ];
  const one = <T extends HTMLElement>(selector: string): T => {
    const found = overviewHost.querySelector<T>(selector);
    if (found === null) throw new Error(`no ${selector}`);
    return found;
  };
  return {
    map,
    minimap,
    nations,
    snapshot,
    onNation,
    onHold,
    onOpenDiplomacy,
    cue,
    state,
    world,
    closeButton: () => one<HTMLButtonElement>('.on-dipmap__close'),
    diplomacyButton: () => one<HTMLButtonElement>('.on-dipmap__diplomacy'),
    unknownStrip: () => one('.on-dipmap__unknown'),
    stripPlaques: () => all('.on-dipmap__unknown .on-dipmap-plaque'),
    plaques: () => all<HTMLButtonElement>('.on-dipmap-plaque--map'),
    pins: () => all('.on-dipmap__pin'),
    nextRead: (): void => {
      state.clock += READ_INTERVAL_MS;
      map.refresh();
    },
  };
}

const nameOn = (plaque: HTMLElement | undefined): string | null | undefined =>
  plaque?.querySelector('.on-dipmap-plaque__name')?.textContent;

describe('createDiplomacyMap', () => {
  it('closes by shutting the overview, handing back the focus it held through the button', () => {
    const { map, minimap, closeButton } = mount([OWN_NATION]);
    map.open();
    map.close();
    expect(minimap.focusOverviewButton).not.toHaveBeenCalled();
    map.open();
    closeButton().focus();
    closeButton().click();
    expect(map.isOpen()).toBe(false);
    expect(minimap.setOverview).toHaveBeenLastCalledWith(false);
    expect(minimap.focusOverviewButton).toHaveBeenCalledOnce();
  });

  it('gives no plaque or pin to a nation absent from the list, its buildings standing or not', () => {
    const { map, plaques, pins, stripPlaques } = mount(
      [ALLY_NATION],
      [hut(1, ALLY, MID, MID), hut(2, FOE, 1, 1)],
    );
    map.open();
    expect(plaques().map(nameOn)).toEqual([ALLY_NATION.name]);
    expect(pins()).toHaveLength(1);
    expect(stripPlaques()).toEqual([]);
  });

  it("answers a press on a nation's plaque with its player, and none on the viewer's own", () => {
    const { map, onNation, plaques } = mount(
      [OWN_NATION, ALLY_NATION],
      [hut(1, VIEWER, MID, MID), hut(2, ALLY, 1, 1)],
    );
    map.open();
    const byName = (name: string | undefined) => plaques().find((plaque) => nameOn(plaque) === name);
    byName(OWN_NATION.name)?.click();
    expect(onNation).not.toHaveBeenCalled();
    byName(ALLY_NATION.name)?.click();
    expect(onNation.mock.calls).toEqual([[ALLY]]);
  });

  it('shuts on the next refresh once it is unavailable, without reading', () => {
    const { map, state, minimap, nations } = mount([OWN_NATION]);
    map.open();
    state.unavailable = true;
    state.clock = READ_INTERVAL_MS;
    map.refresh();
    expect(map.isOpen()).toBe(false);
    expect(minimap.setOverview).toHaveBeenLastCalledWith(false);
    expect(minimap.focusOverviewButton).not.toHaveBeenCalled();
    expect(nations).toHaveBeenCalledOnce();
  });

  it('holds the game while it stands, however it shuts, and not when it refuses to open', () => {
    const { map, state, onHold, closeButton } = mount([OWN_NATION]);
    state.unavailable = true;
    map.open();
    expect(onHold).not.toHaveBeenCalled();
    state.unavailable = false;
    map.open();
    map.open();
    closeButton().click();
    map.open();
    state.unavailable = true;
    map.refresh();
    expect(onHold.mock.calls).toEqual([[true], [false], [true], [false]]);
  });
});
