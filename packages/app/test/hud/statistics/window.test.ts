// @vitest-environment jsdom

import { JOB_CIVILIST } from '@open-northland/content/catalog/jobs';
import { currentLocale, setActiveLocale } from '@open-northland/i18n';
import type { HudModel } from '@open-northland/render';
import { TICKS_PER_MINUTE } from '@open-northland/sim';
import { HUMAN_PLAYER } from '@open-northland/world/game/rules';
import { inlineSessionHost } from '@open-northland/world/session/index';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { StatisticsHost } from '../../../src/hud/statistics/reads.js';
import type { StatisticsTabFactory } from '../../../src/hud/statistics/tab.js';
import {
  createStatisticsWindow,
  type StatisticsSeam,
  type StatisticsWindow,
  statisticsWindowWidth,
} from '../../../src/hud/statistics/window.js';
import { createSceneSim, getScene } from '../../../src/scenes/index.js';
import { seatPerson } from '../../support/statistics.js';

const locale = currentLocale();
const IDLE_MEN = [11, 12, 13];
const SELECTED = 7;
/** Frames a minute of play draws at a steady rate, each with a tick. */
const FRAMES_IN_A_MINUTE = 120;
/** Ms after which a failed read has been asked again. */
const RETRY_AFTER_MS = 2000;

function sandboxHost(): StatisticsHost {
  const scene = getScene('sandbox');
  if (scene === undefined) throw new Error("no 'sandbox' scene in the registry");
  const sim = createSceneSim(scene);
  for (let i = 0; i <= TICKS_PER_MINUTE; i++) sim.step();
  return inlineSessionHost(sim);
}
const realHost = sandboxHost();

interface Mounted {
  readonly window: StatisticsWindow;
  readonly plane: HTMLElement;
  readonly reads: () => number;
  readonly setTick: (tick: number) => void;
  readonly selections: [readonly number[], boolean][];
}

let mounted: StatisticsWindow | null = null;

function mount(
  tabs?: Parameters<typeof createStatisticsWindow>[0]['tabs'],
  result?: StatisticsSeam['result'],
  seamPatch: Partial<StatisticsSeam> = {},
): Mounted {
  let reads = 0;
  let tick = 3 * TICKS_PER_MINUTE + 5;
  const host: StatisticsHost = {
    playerLedger: (seat) => {
      reads += 1;
      return realHost.playerLedger(seat);
    },
    playerHistory: (seat, from) => realHost.playerHistory(seat, from),
    playerDeathLog: (seat, from) => realHost.playerDeathLog(seat, from),
    playerCombat: (seat) => realHost.playerCombat(seat),
    playerScore: (seat, from) => realHost.playerScore(seat, from),
    playerBuildings: (seat) => realHost.playerBuildings(seat),
    content: realHost.content,
  };
  const selections: [readonly number[], boolean][] = [];
  const seam: StatisticsSeam = {
    host,
    viewer: () => ({ seat: HUMAN_PLAYER, matchOver: false }),
    tick: () => tick,
    watchedName: () => null,
    idle: () => IDLE_MEN,
    selection: () => new Set([SELECTED]),
    onSelect: (ids, show) => selections.push([ids, show]),
    buildings: { states: () => [], counts: () => new Map(), staffing: () => [], version: () => 0 },
    people: { people: () => [] },
    seatName: (player) => `Seat ${player}`,
    seatColour: () => 0,
    peaceEnd: () => null,
    centreOn: () => undefined,
    deadName: (entry) => `#${entry.settler}`,
    ...(result === undefined ? {} : { result }),
    ...seamPatch,
  };
  const plane = document.createElement('div');
  document.body.append(plane);
  mounted = createStatisticsWindow({
    plane,
    art: '',
    naming: {
      jobLabel: () => undefined,
      goodLabel: () => undefined,
      buildingLabel: () => undefined,
      goodIdOf: () => undefined,
    },
    seam,
    tooltip: { show: () => undefined, hide: () => undefined },
    cue: () => undefined,
    ...(tabs === undefined ? {} : { tabs }),
  });
  return {
    window: mounted,
    plane,
    reads: () => reads,
    setTick: (next) => {
      tick = next;
    },
    selections,
  };
}

const settle = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

const model = (tick: number, population: number, idle: number): HudModel => ({
  tick,
  player: HUMAN_PLAYER,
  population,
  jobs: [{ jobType: JOB_CIVILIST, count: idle, female: 0 }],
  stocks: [],
});

function tabButton(plane: HTMLElement, index: number): HTMLButtonElement {
  const button = plane.querySelectorAll<HTMLButtonElement>('.on-tab')[index];
  if (button === undefined) throw new Error(`no tab ${index}`);
  return button;
}

beforeEach(() => setActiveLocale('eng'));
afterEach(() => {
  vi.restoreAllMocks();
  mounted?.dispose();
  mounted = null;
  document.body.replaceChildren();
  setActiveLocale(locale);
});

describe('statistics window', () => {
  it('takes one width per screen: clear of the selection panel on either side, never under its least', () => {
    expect(statisticsWindowWidth({ width: 1366, height: 768 })).toBe(730);
    expect(statisticsWindowWidth({ width: 1920, height: 1080 })).toBe(992);
    expect(statisticsWindowWidth({ width: 910, height: 512 })).toBe(720);
  });

  it('reads on open, on a new sample and on a tab switch, never per tick or while shut', async () => {
    const { window, plane, reads, setTick } = mount();
    window.toggle();
    await settle();
    expect(reads()).toBe(1);

    const start = 3 * TICKS_PER_MINUTE + 5;
    for (let frame = 0; frame < FRAMES_IN_A_MINUTE; frame++) {
      const tick = start + Math.floor((frame * (TICKS_PER_MINUTE - 10)) / FRAMES_IN_A_MINUTE);
      setTick(tick);
      window.update(model(tick, 20, 2));
      window.refresh();
      await settle();
    }
    expect(reads()).toBe(1);

    setTick(4 * TICKS_PER_MINUTE + 1);
    window.refresh();
    await settle();
    expect(reads()).toBe(2);

    tabButton(plane, 1).click();
    window.refresh();
    await settle();
    expect(reads()).toBe(3);

    window.close();
    setTick(6 * TICKS_PER_MINUTE + 1);
    window.refresh();
    await settle();
    expect(reads()).toBe(3);
  });

  it('asks again after a read that failed, a moment later', async () => {
    let failing = true;
    let now = 0;
    vi.spyOn(performance, 'now').mockImplementation(() => now);
    const { window, plane } = mount(undefined, undefined, {
      host: {
        ...realHost,
        playerLedger: (seat) => {
          const answer = failing ? Promise.reject(new Error('lost')) : realHost.playerLedger(seat);
          failing = false;
          return answer;
        },
      },
    });
    const loading = (): boolean => plane.querySelector<HTMLElement>('.on-stats-loading')?.hidden === false;
    window.toggle();
    await settle();
    window.refresh();
    await settle();
    expect(loading()).toBe(true);
    now = RETRY_AFTER_MS;
    window.refresh();
    await settle();
    expect(loading()).toBe(false);
  });

  it('shows the loading line only until the first read lands', async () => {
    const { window, plane } = mount();
    const loading = (): boolean => plane.querySelector<HTMLElement>('.on-stats-loading')?.hidden === false;
    window.toggle();
    expect(loading()).toBe(true);
    await settle();
    expect(loading()).toBe(false);
    window.close();
    window.toggle();
    expect(loading()).toBe(false);
  });

  it("writes the header's people from the tick's model without reading", async () => {
    const { window, plane, reads } = mount();
    window.toggle();
    await settle();
    window.update(model(3 * TICKS_PER_MINUTE + 6, 42, 5));
    const values = [...plane.querySelectorAll('.on-stats-head__value')].map((node) => node.textContent);
    expect(values).toContain('42');
    expect(values).toContain('5');
    expect(reads()).toBe(1);
  });

  it('selects the idle men as the residents window does: plain replaces, Ctrl adds, both keep it open', async () => {
    const { window, plane, selections } = mount();
    window.toggle();
    await settle();
    const idle = plane.querySelectorAll<HTMLButtonElement>('button.on-stats-head__item')[1];
    if (idle === undefined) throw new Error('the idle figure is a button');
    idle.dispatchEvent(new MouseEvent('click', { bubbles: true, ctrlKey: true }));
    expect(selections.at(-1)).toEqual([[SELECTED, ...IDLE_MEN], false]);
    expect(window.isOpen()).toBe(true);
    idle.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(selections.at(-1)).toEqual([IDLE_MEN, true]);
    expect(window.isOpen()).toBe(true);
  });

  it('stays open when a row shows a building, a person or a place on the map', async () => {
    const showing: StatisticsTabFactory = (deps) => {
      const element = document.createElement('div');
      const press = document.createElement('button');
      press.className = 'show-things';
      press.addEventListener('click', () => {
        deps.select([SELECTED], true);
        deps.centreOn({ hx: 2, hy: 4 });
      });
      element.append(press);
      return { element, update: () => undefined, dispose: () => undefined };
    };
    const { window, plane, selections } = mount({ economy: showing });
    window.toggle();
    await settle();
    plane.querySelector<HTMLButtonElement>('.show-things')?.click();
    expect(selections.at(-1)).toEqual([[SELECTED], true]);
    expect(window.isOpen()).toBe(true);
  });

  it('picks tabs by keys 1 to 5', async () => {
    const { window, plane } = mount();
    window.toggle();
    await settle();
    plane
      .querySelector('.on-window')
      ?.dispatchEvent(new KeyboardEvent('keydown', { key: '5', bubbles: true }));
    expect(tabButton(plane, 4).getAttribute('aria-selected')).toBe('true');
  });

  it('takes the keyboard focus when it opens, so its keys work without a click', async () => {
    const { window, plane } = mount();
    window.toggle();
    await settle();
    expect(plane.querySelector('.on-window')?.contains(document.activeElement)).toBe(true);
  });

  it("offers a spectator watching no seat the seats to watch, without any seat's figures", async () => {
    const SEATS = [0, 1, 2];
    const watched: number[] = [];
    const { window, plane } = mount(undefined, undefined, {
      viewer: () => ({ seat: null, matchOver: false }),
      watchable: { seats: () => SEATS, watch: (seat) => watched.push(seat) },
    });
    window.toggle();
    await settle();
    const chips = [...plane.querySelectorAll<HTMLButtonElement>('.on-stats-seats .on-stats-chip')];
    expect(chips.map((chip) => chip.textContent)).toEqual(['Seat 0', 'Seat 1', 'Seat 2']);
    expect(plane.querySelector<HTMLElement>('.on-stats-head')?.hidden).toBe(true);
    chips[1]?.click();
    expect(watched).toEqual([1]);
  });

  it("shows a newly watched seat's people and buildings at once while the game stands still", async () => {
    const OTHER = HUMAN_PLAYER + 1;
    const PEOPLE = new Map([
      [HUMAN_PLAYER, [seatPerson(1), seatPerson(2)]],
      [OTHER, [seatPerson(3)]],
    ]);
    let seat = HUMAN_PLAYER;
    const reported: number[] = [];
    const { window, plane } = mount(undefined, undefined, {
      viewer: () => ({ seat, matchOver: false }),
      people: { people: (of) => PEOPLE.get(of) ?? [] },
      host: {
        ...realHost,
        playerBuildings: (of) => {
          reported.push(of);
          return realHost.playerBuildings(of);
        },
      },
    });
    const men = (): string | null | undefined =>
      plane.querySelector('.on-stats-people .on-stats-figures .on-stats-figure b')?.textContent;
    window.toggle();
    await settle();
    tabButton(plane, 2).click();
    expect(men()).toBe('2');

    seat = OTHER;
    window.refresh();
    await settle();
    expect(men()).toBe('1');

    tabButton(plane, 1).click();
    await settle();
    seat = HUMAN_PLAYER;
    window.refresh();
    await settle();
    expect(reported.at(-1)).toBe(HUMAN_PLAYER);
  });

  it('offers the match summary only once it has been shown, and opens it over the window', async () => {
    let shown = false;
    let opened = 0;
    const { window, plane } = mount(undefined, { shown: () => shown, open: () => (opened += 1) });
    const summary = (): HTMLButtonElement | null =>
      plane.querySelector<HTMLButtonElement>('.on-stats-result');
    window.toggle();
    await settle();
    expect(summary()?.hidden).toBe(true);
    shown = true;
    window.refresh();
    expect(summary()?.hidden).toBe(false);
    summary()?.click();
    expect(opened).toBe(1);
    expect(window.isOpen()).toBe(true);
  });
});
