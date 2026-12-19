// @vitest-environment jsdom

import { currentLocale, setActiveLocale } from '@open-northland/i18n';
import {
  components,
  type PlayerHistoryView,
  type PlayerLedger,
  playerCombat,
  TICKS_PER_MINUTE,
} from '@open-northland/sim';
import { inlineSessionHost } from '@open-northland/world/session/index';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { LiveBuilding } from '../../../../../src/hud/statistics/buildings.js';
import type { SeatStatistics } from '../../../../../src/hud/statistics/reads.js';
import type { StatisticsTab } from '../../../../../src/hud/statistics/tab.js';
import { createEconomyTab } from '../../../../../src/hud/statistics/tabs/economy/tab.js';
import { createSceneSim, getScene } from '../../../../../src/scenes/index.js';

const locale = currentLocale();
const MINUTE = TICKS_PER_MINUTE;
const BAKERY_ID = 7;

function sandboxSim() {
  const scene = getScene('sandbox');
  if (scene === undefined) throw new Error("no 'sandbox' scene in the registry");
  return createSceneSim(scene);
}
const sim = sandboxSim();
const { content } = inlineSessionHost(sim);
const typeOf = (id: string): number => {
  const good = content.goods.find((g) => g.id === id);
  if (good === undefined) throw new Error(`no good '${id}'`);
  return good.typeId;
};
const FLOUR = typeOf('flour');
const BREAD = typeOf('bread');
const bakery = content.buildings.find((b) =>
  b.recipes.some((r) => r.outputs.some((o) => o.goodType === BREAD)),
);

function stats(): SeatStatistics {
  const ticks = [MINUTE, 2 * MINUTE, 3 * MINUTE];
  const totals = {} as Record<components.HistoryTotal, readonly number[]>;
  for (const total of components.HISTORY_TOTALS) totals[total] = ticks.map(() => 0);
  const history: PlayerHistoryView = {
    player: 0,
    ticks,
    totals,
    stock: new Map([
      [FLOUR, [9, 6, 3]],
      [BREAD, [1, 2, 3]],
    ]),
    worn: new Map(),
    produced: new Map([[BREAD, [1, 2, 3]]]),
    consumed: new Map([[FLOUR, [3, 6, 9]]]),
    buildingTypes: new Map(),
    soldierKits: [],
    soldiersKilled: [],
    buildingsRazed: new Map(),
  };
  const ledger: PlayerLedger = {
    humansDied: 0,
    soldiersDied: 0,
    humansKilled: 0,
    settlersBorn: 0,
    settlersTrained: new Map(),
    buildingsFinished: 0,
    goodsProduced: new Map([[BREAD, 3]]),
    goodsConsumed: new Map([[FLOUR, 9]]),
    goodsTradedIn: new Map(),
    goodsTradedOut: new Map(),
    goodsSharedIn: new Map(),
    goodsSharedOut: new Map(),
  };
  return {
    seat: 0,
    fromTick: 0,
    ledger,
    history,
    score: [],
    deaths: [],
    combat: playerCombat(sim.world, 0),
  };
}

let tab: StatisticsTab | null = null;
let answersVersion = 0;
let bakeryState: LiveBuilding['state'] = { kind: 'noWorker' };
const selections: [readonly number[], boolean][] = [];

function mount(liveStock: ReadonlyMap<number, number> = new Map()): StatisticsTab {
  const made = createEconomyTab({
    naming: {
      jobLabel: () => undefined,
      goodLabel: (good) => content.goods.find((g) => g.typeId === good)?.id,
      buildingLabel: () => 'Bakery',
      goodIdOf: (good) => content.goods.find((g) => g.typeId === good)?.id,
    },
    content,
    buildings: {
      states: (types): LiveBuilding[] =>
        bakery !== undefined && types.includes(bakery.typeId)
          ? [{ id: BAKERY_ID, type: bakery.typeId, state: bakeryState, status: 'No workers' }]
          : [],
      counts: (types) => new Map(types.map((type) => [type, 1])),
      staffing: () => [],
      version: () => answersVersion,
    },
    tick: () => 3 * MINUTE + 1,
    peopleIn: () => 0,
    liveStock: () => liveStock,
    people: () => [],
    buildingsReport: () => Promise.resolve(null),
    showTab: () => undefined,
    pickRange: () => undefined,
    select: (ids, show) => selections.push([ids, show]),
    seats: { name: (player) => `Seat ${player}`, colour: () => 0 },
    peaceEnd: () => null,
    centreOn: () => undefined,
    deadName: (entry) => `#${entry.settler}`,
    cue: () => undefined,
  });
  document.body.append(made.element);
  made.update({ stats: stats(), range: null, shown: null, nowTick: 3 * MINUTE + 1 });
  tab = made;
  return made;
}

const rowNamed = (root: HTMLElement, name: string): HTMLElement => {
  const row = [...root.querySelectorAll<HTMLElement>('.on-grid__row')].find((r) =>
    r.textContent?.includes(name),
  );
  if (row === undefined) throw new Error(`no row '${name}'`);
  return row;
};

beforeEach(() => setActiveLocale('eng'));
afterEach(() => {
  tab?.dispose();
  tab = null;
  selections.length = 0;
  answersVersion = 0;
  bakeryState = { kind: 'noWorker' };
  document.body.replaceChildren();
  setActiveLocale(locale);
});

describe('economy tab', () => {
  it('lists the falling good first and shows it in the panel before any press, a press showing another', () => {
    const economy = mount();
    const names = [...economy.element.querySelectorAll('.on-grid__row')].map((r) => r.textContent ?? '');
    expect(names[0]).toContain('flour');
    const title = (): string | null | undefined =>
      economy.element.querySelector('.on-stats-good:not(.on-stats-good--empty) .on-stats-good__title')
        ?.textContent;
    expect(title()).toBe('flour');
    rowNamed(economy.element, 'bread').click();
    expect(title()).toBe('bread');
    rowNamed(economy.element, 'bread').click();
    expect(title()).toBe('bread');
  });

  it('lists a dish held at its maker as the food it becomes, never as a row of its own', () => {
    const economy = mount(new Map([[typeOf('fish'), 2]]));
    const names = [...economy.element.querySelectorAll('.on-grid__row')].map((r) => r.textContent ?? '');
    expect(names.some((name) => name.includes('fish'))).toBe(false);
    expect(names.some((name) => name.includes('food_simple'))).toBe(true);
  });

  it('names a stopped producer and shows it on a plain press, adding it to the selection on Ctrl', () => {
    if (bakery === undefined) throw new Error('the sandbox content bakes bread');
    const economy = mount();
    rowNamed(economy.element, 'bread').click();
    economy.refresh?.();
    const producer = economy.element.querySelector<HTMLElement>('.on-stats-bld--stopped');
    expect(producer?.textContent).toContain('no worker');
    producer?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    producer?.dispatchEvent(new MouseEvent('click', { bubbles: true, ctrlKey: true }));
    expect(selections).toEqual([
      [[BAKERY_ID], true],
      [[BAKERY_ID], false],
    ]);
  });

  it('reads the producers again when their answers land on a paused game', () => {
    const economy = mount();
    rowNamed(economy.element, 'bread').click();
    bakeryState = { kind: 'working' };
    economy.refresh?.();
    expect(economy.element.querySelector('.on-stats-bld--stopped')).not.toBeNull();
    answersVersion += 1;
    economy.refresh?.();
    expect(economy.element.querySelector('.on-stats-bld--stopped')).toBeNull();
  });

  it("picks a chain link as the shown good and moves the table's row to it", () => {
    const economy = mount();
    rowNamed(economy.element, 'bread').click();
    const flour = [...economy.element.querySelectorAll<HTMLElement>('.on-stats-link')].find((chip) =>
      chip.textContent?.includes('flour'),
    );
    flour?.click();
    expect(economy.element.querySelector('.on-stats-good__title')?.textContent).toBe('flour');
    expect(economy.element.querySelector('.on-grid__row--active')?.textContent).toContain('flour');
  });

  it('keeps a chain link to a good the seat never held through the next read', () => {
    const economy = mount();
    const title = (): string | null | undefined =>
      economy.element.querySelector('.on-stats-good:not(.on-stats-good--empty) .on-stats-good__title')
        ?.textContent;
    const unlisted = [...economy.element.querySelectorAll<HTMLElement>('.on-stats-link')].find(
      (chip) => !chip.textContent?.includes('bread'),
    );
    if (unlisted === undefined) throw new Error('flour is milled from a good the seat does not hold');
    unlisted.click();
    const picked = title();
    expect(picked).not.toBe('flour');
    economy.update({ stats: stats(), range: null, shown: null, nowTick: 3 * MINUTE + 1 });
    expect(title()).toBe(picked);
  });
});
