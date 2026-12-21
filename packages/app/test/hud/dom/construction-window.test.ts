// @vitest-environment jsdom

import { messages } from '@open-northland/i18n';
import type { HudModel } from '@open-northland/render';
import type { Paper } from '@open-northland/sim';
import { afterEach, expect, it, vi } from 'vitest';
import {
  AVAILABILITY_REFRESH_MS,
  type ConstructionWindowDeps,
  createConstructionWindow,
} from '../../../src/hud/dom/construction-window.js';
import {
  type BuildingAvailability,
  type MenuBuildingEntry,
  OPEN_AVAILABILITY,
} from '../../../src/hud/tool-panel/building-menu.js';
import type { HouseLook } from '../../../src/hud/tool-panel/placement.js';

const VIKING = 1;
const FARM = 12;
const HEADQUARTERS = 1;
/** The headquarters' two viking looks, its default ship and its hall, and the farm's one. */
const HQ_SHIP_LOOK = 3;
const HQ_HALL_LOOK = 4;
const FARM_LOOK = 5;
const FORBIDDEN: BuildingAvailability = { kind: 'forbidden' };

function houseLook(look: number, typeId: number): HouseLook {
  return { look, typeId, topStage: 0 };
}

/** One look of every type, its id the type's. */
const ONE_LOOK_EACH = (typeId: number): readonly HouseLook[] => [houseLook(typeId, typeId)];

afterEach(() => {
  document.body.replaceChildren();
  vi.restoreAllMocks();
});

function windowDeps(plane: HTMLElement, entries: readonly MenuBuildingEntry[]): ConstructionWindowDeps {
  return {
    tooltip: { show: () => undefined, hide: () => undefined },
    plane,
    highlights: { mark: () => () => undefined },
    entries,
    thumbs: { paint: () => false, holds: () => false, lookOf: () => undefined },
    pack: null,
    goodIdOf: () => undefined,
    goodLabel: (goodType) => `#${goodType}`,
    papers: () => [],
    papersBanned: () => false,
    paperLabel: () => '',
    buildingLabel: (typeId) => `#${typeId}`,
    homeTribe: VIKING,
    buildTribes: () => [VIKING],
    houseLooks: ONE_LOOK_EACH,
    answersVersion: () => 0,
    onPick: () => undefined,
    tools: [],
    onPickTool: () => undefined,
    onPickPaper: () => undefined,
    onHelp: () => undefined,
    cue: () => undefined,
  };
}

it('lists a house a script allowed while the world is paused, once the answer lands', () => {
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 40, 33));
  let availability: BuildingAvailability = FORBIDDEN;
  let answers = 0;
  const farm: MenuBuildingEntry = {
    typeId: FARM,
    label: 'Farm',
    kind: 'work',
    cost: [],
    trades: [],
    availability: () => availability,
  };
  const plane = document.createElement('div');
  document.body.append(plane);
  const window = createConstructionWindow({ ...windowDeps(plane, [farm]), answersVersion: () => answers });
  const listed = (): number => plane.querySelectorAll('.on-bcard').length;
  try {
    // The paused world's one model: the window opens on the answer held from before the script's result.
    const model: HudModel = { tick: 8, player: 0, population: 0, jobs: [], stocks: [] };
    const opened = 1000;
    const now = vi.spyOn(performance, 'now').mockReturnValue(opened);
    window.update(model);
    window.toggle();
    expect(listed()).toBe(0);

    availability = OPEN_AVAILABILITY;
    window.update(model);
    expect(listed()).toBe(0);

    // The answer lands, but the entries' availability is read at most every quarter second.
    answers += 1;
    window.update(model);
    expect(listed()).toBe(0);
    now.mockReturnValue(opened + AVAILABILITY_REFRESH_MS);
    window.update(model);
    expect(listed()).toBe(1);
  } finally {
    window.dispose();
  }
});

it('opens in the view the player last chose and reports a new choice', () => {
  const plane = document.createElement('div');
  document.body.append(plane);
  const chosen: string[] = [];
  const window = createConstructionWindow({
    ...windowDeps(plane, []),
    view: 'list',
    onViewChange: (view) => chosen.push(view),
  });
  try {
    const parchment = plane.querySelector<HTMLElement>('.on-catalog');
    const [grid] = plane.querySelectorAll<HTMLButtonElement>('.on-view:not(.on-nations) .on-view__button');
    expect(parchment?.dataset.view).toBe('list');
    grid?.click();
    expect(parchment?.dataset.view).toBe('grid');
    expect(chosen).toEqual(['grid']);
  } finally {
    window.dispose();
  }
});

it("lists a paper's house in each of its looks and spends the plan on the one picked", () => {
  const plane = document.createElement('div');
  document.body.append(plane);
  const hqPaper: Paper = { kind: 'placeHouse', param: HEADQUARTERS };
  const farmPaper: Paper = { kind: 'placeHouse', param: FARM };
  const picked: [Paper, number | undefined][] = [];
  const window = createConstructionWindow({
    ...windowDeps(plane, []),
    papers: () => [hqPaper, farmPaper],
    houseLooks: (typeId) =>
      typeId === HEADQUARTERS
        ? [houseLook(HQ_SHIP_LOOK, HEADQUARTERS), houseLook(HQ_HALL_LOOK, HEADQUARTERS)]
        : [houseLook(FARM_LOOK, FARM)],
    onPickPaper: (paper, house) => picked.push([paper, house?.look]),
  });
  const cards = () => [...plane.querySelectorAll<HTMLButtonElement>('.on-bcard--paper .on-bcard__pick')];
  try {
    window.toggle();
    plane.querySelector<HTMLButtonElement>('.on-button--accent')?.click();
    expect(cards()).toHaveLength(2);

    // The headquarters stands as its ship or its hall: the plan waits for the choice.
    cards()[0]?.click();
    expect(picked).toEqual([]);
    expect(cards()).toHaveLength(2);
    plane.querySelector<HTMLButtonElement>('.on-tab--back')?.click();
    expect(cards()).toHaveLength(2);
    cards()[0]?.click();
    cards()[1]?.click();
    expect(picked).toEqual([[hqPaper, HQ_HALL_LOOK]]);

    // A house of one look goes to placement at once.
    window.resume();
    plane.querySelector<HTMLButtonElement>('.on-tab--back')?.click();
    cards()[1]?.click();
    expect(picked.at(-1)).toEqual([farmPaper, FARM_LOOK]);
  } finally {
    window.dispose();
  }
});

it('says on the empty papers page that the game bans papers', () => {
  const plane = document.createElement('div');
  document.body.append(plane);
  const window = createConstructionWindow({ ...windowDeps(plane, []), papersBanned: () => true });
  try {
    window.toggle();
    plane.querySelector<HTMLButtonElement>('.on-button--accent')?.click();
    const notes = [...plane.querySelectorAll('.on-catalog__empty span')].map((span) => span.textContent);
    expect(notes).toContain(messages().hud.construction.papersBannedText);
    expect(notes).not.toContain(messages().hud.construction.papersEmptyText);
  } finally {
    window.dispose();
  }
});

it('lists no card of a type the shown nation builds no look of, and picks the default look of the rest', () => {
  const plane = document.createElement('div');
  document.body.append(plane);
  const entry = (typeId: number): MenuBuildingEntry => ({
    typeId,
    label: `#${typeId}`,
    kind: 'work',
    cost: [],
    trades: [],
  });
  const picked: number[] = [];
  const window = createConstructionWindow({
    ...windowDeps(plane, [entry(FARM), entry(HEADQUARTERS)]),
    houseLooks: (typeId) => (typeId === FARM ? [houseLook(FARM_LOOK, FARM)] : []),
    onPick: (house) => picked.push(house.look),
  });
  try {
    window.toggle();
    const cards = [
      ...plane.querySelectorAll<HTMLButtonElement>('.on-bcard:not(.on-bcard--paper) .on-bcard__pick'),
    ];
    expect(cards).toHaveLength(1);
    cards[0]?.click();
    expect(picked).toEqual([FARM_LOOK]);
  } finally {
    window.dispose();
  }
});
