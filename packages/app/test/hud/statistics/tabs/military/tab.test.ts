// @vitest-environment jsdom

import { currentLocale, setActiveLocale } from '@open-northland/i18n';
import { components, TICKS_PER_MINUTE } from '@open-northland/sim';
import { sandboxContent } from '@open-northland/world/game/sandbox/index';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { SeatStatistics } from '../../../../../src/hud/statistics/reads.js';
import type { SeatPerson } from '../../../../../src/hud/statistics/seat-people.js';
import type { StatisticsTab } from '../../../../../src/hud/statistics/tab.js';
import { createMilitaryTab } from '../../../../../src/hud/statistics/tabs/military/tab.js';
import {
  combatSummary,
  historyOf,
  noPeople,
  seatPerson,
  seatStatistics,
  tabDeps,
} from '../../../../support/statistics.js';

const locale = currentLocale();
const content = sandboxContent();
const MINUTE = TICKS_PER_MINUTE;
const SWORD = 40;
const MAIL = 41;
const SWORD_KIT = components.soldierKitKey(SWORD, undefined);
const BARE = components.soldierKitKey(undefined, undefined);

const swordsman = (id: number, fightPct = 0): SeatPerson =>
  seatPerson(id, { kind: 'soldier', held: [{ goodType: SWORD, slot: 'weapon' }], fightPct });
const mailedSwordsman = (id: number, fightPct: number): SeatPerson =>
  seatPerson(id, {
    kind: 'soldier',
    held: [
      { goodType: SWORD, slot: 'weapon' },
      { goodType: MAIL, slot: 'armor' },
    ],
    fightPct,
  });

/** A war against `opponents` seats, each of whom lost one sworded soldier to the seat. */
function warStats(opponents: number): SeatStatistics {
  const kills = new Map(
    Array.from({ length: opponents }, (_, at) => [
      at + 1,
      { ...noPeople(), soldier: new Map([[SWORD_KIT, 1]]) },
    ]),
  );
  return seatStatistics({
    history: historyOf([MINUTE, 2 * MINUTE, 3 * MINUTE], {
      enemySoldiersKilled: [0, 1, opponents],
      soldiersDied: [0, 0, 1],
    }),
    combat: combatSummary({
      kills,
      losses: { ...noPeople(), soldier: new Map([[BARE, 1]]) },
      soldiersTrained: 3,
      enemySoldiersKilled: [{ weaponGood: SWORD, armorGood: undefined, killed: opponents }],
    }),
    ledger: { ...seatStatistics().ledger, soldiersDied: 1 },
  });
}

let tab: StatisticsTab | null = null;
const selections: [readonly number[], boolean][] = [];

function mount(people: readonly SeatPerson[], stats: SeatStatistics): StatisticsTab {
  const made = createMilitaryTab(
    tabDeps(content, {
      people: () => people,
      select: (ids, show) => selections.push([ids, show]),
    }),
  );
  document.body.append(made.element);
  made.show?.();
  made.update({ stats, range: null, shown: null, nowTick: 3 * MINUTE + 1 });
  tab = made;
  return made;
}

const shown = (root: HTMLElement, selector: string): boolean => {
  const node = root.querySelector<HTMLElement>(selector);
  return node !== null && !node.hidden;
};

beforeEach(() => setActiveLocale('eng'));
afterEach(() => {
  tab?.dispose();
  tab = null;
  selections.length = 0;
  document.body.replaceChildren();
  setActiveLocale(locale);
});

describe('military tab', () => {
  it('lists the army by weapon with its mean experience, opens it onto armours and selects a row', () => {
    const military = mount([swordsman(1, 20), mailedSwordsman(2, 40)], warStats(2));
    // The soldiers now stand in the window's head, not again here.
    const summary = military.element.querySelector('.on-stats-figures')?.textContent ?? '';
    expect(summary).not.toContain('Soldiers');
    expect(summary).toContain('Trained3');
    expect(summary).toContain('Lost1');
    const army = military.element.querySelector('.on-grid');
    const rows = (): HTMLElement[] => [...(army?.querySelectorAll<HTMLElement>('.on-grid__row') ?? [])];
    // Kit, alive now, lost, experience: the sworded two first, the unarmed one who fell muted under them.
    expect(rows().map((row) => row.textContent)).toEqual([`good ${SWORD}2030%`, 'No weapon or armour01–']);
    expect(rows()[1]?.classList.contains('on-grid__row--inactive')).toBe(true);
    rows()[0]?.dispatchEvent(new MouseEvent('click', { bubbles: true, ctrlKey: true }));
    rows()[0]
      ?.querySelector('.on-stats-go')
      ?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(rows().map((row) => row.textContent)).toEqual([
      `good ${SWORD}2030%`,
      'No armour1020%',
      `good ${MAIL}1040%`,
      'No weapon or armour01–',
    ]);
    rows()[2]?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(selections).toEqual([
      [[1, 2], false],
      [[2], true],
    ]);
    // The keyboard shuts and opens the group too: Left on the group's row, then Right.
    const press = (key: string): boolean => military.onKey?.(new KeyboardEvent('keydown', { key })) === true;
    expect(press('Home')).toBe(true);
    expect(rows()[0]?.getAttribute('aria-expanded')).toBe('true');
    expect(press('ArrowLeft')).toBe(true);
    expect(rows()).toHaveLength(2);
    expect(rows()[0]?.getAttribute('aria-expanded')).toBe('false');
    expect(press('ArrowRight')).toBe(true);
    expect(rows()).toHaveLength(4);
    // A row that opens nothing leaves the arrows to the window.
    expect(press('End')).toBe(true);
    expect(press('ArrowRight')).toBe(false);
  });

  it('opens a weapon in the army table without opening the same weapon among the kills', () => {
    const stats = seatStatistics({
      combat: combatSummary({
        kills: new Map([
          [
            1,
            {
              ...noPeople(),
              soldier: new Map([
                [SWORD_KIT, 1],
                [components.soldierKitKey(SWORD, MAIL), 1],
              ]),
            },
          ],
        ]),
      }),
    });
    const military = mount([swordsman(1), mailedSwordsman(2, 0)], stats);
    const rowsOf = (selector: string): number =>
      military.element.querySelectorAll(`${selector} .on-grid__row`).length;
    expect(rowsOf('.on-stats-mil__kills')).toBe(1);
    military.element
      .querySelector('.on-grid .on-stats-go')
      ?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(rowsOf('.on-grid:not(.on-stats-mil__kills)')).toBe(3);
    expect(rowsOf('.on-stats-mil__kills')).toBe(1);
  });

  it('draws kills up and deaths down, and filters the kills by opponent chips up to four', () => {
    const military = mount([swordsman(1)], warStats(2));
    expect(military.element.querySelectorAll('.on-chart__bars .on-chart__bar').length).toBe(3);
    expect(military.element.querySelectorAll('.on-chart__bars--down .on-chart__bar').length).toBe(1);
    const chips = [...military.element.querySelectorAll<HTMLButtonElement>('.on-stats-chip')];
    expect(chips.map((chip) => chip.textContent)).toEqual(['All2', 'Seat 11', 'Seat 21']);
    chips[1]?.click();
    expect(chips[1]?.getAttribute('aria-pressed')).toBe('true');
    expect(shown(military.element, '.on-stats-opponents__select')).toBe(false);
    tab?.dispose();
    const crowded = mount([swordsman(1)], warStats(5));
    expect(shown(crowded.element, '.on-stats-opponents__select')).toBe(true);
    expect(shown(crowded.element, '.on-stats-chips')).toBe(false);
  });

  it('draws the empty fights chart and the army table saying the seat has no army yet', () => {
    const military = mount([], seatStatistics());
    expect(military.element.querySelector<HTMLElement>('.on-chart__plot')?.hidden).toBe(false);
    const army = military.element.querySelector<HTMLElement>('.on-grid');
    expect(army?.querySelector('.on-grid__head')).not.toBeNull();
    expect(army?.querySelector<HTMLElement>('.on-grid__empty')?.textContent).toBe(
      'No army yet. Soldiers come from the barracks.',
    );
    expect(military.element.querySelector('.on-stats-mil__kills')?.hasAttribute('hidden')).toBe(true);
  });
});
