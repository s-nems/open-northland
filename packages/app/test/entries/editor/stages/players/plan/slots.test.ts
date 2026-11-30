// @vitest-environment jsdom

import { describe, expect, it } from 'vitest';
import { seatRow } from '../../../../../../../editor/test/fixtures/players.js';
import {
  click,
  control,
  DETAIL_TAB,
  drawn,
  openDetailTab,
  openPlayersStage,
  usePlayersStageDom,
} from '../../../../../support/players-stage.js';

usePlayersStageDom();

/** Seat 1's plan: a signal's condition at slot 2, a timer at slot 5 whose pause is no whole second,
 *  and the map's signal „Róg” at slot 5. */
const SIGNALLED = {
  seats: [seatRow(0, 'blue', { type: 'human' }), seatRow(1, 'red')],
  signals: [{ id: 'sg1', slot: 5, label: 'Róg' }],
  computer: [
    {
      seat: 1,
      allDisabled: false,
      computerDisabled: false,
      disabledModules: [],
      conditions: [
        { slot: 2, kind: 'onExternal', raised: false },
        { slot: 5, kind: 'onTimer', delayTicks: 0, activeTicks: 720, inactiveTicks: 6400 },
      ],
      tasks: [],
      unparsed: [],
    },
  ],
};
const planControl = (key: string) =>
  document.querySelector<HTMLElement>(`.editor-plan [data-focus="${key}"]`);
const entry = (text: string) =>
  [...document.querySelectorAll('.editor-plan-window .editor-choices__entry')].find((each) =>
    each.textContent?.startsWith(text),
  );

async function openPlan(fields = SIGNALLED) {
  const opened = await openPlayersStage(fields, 'scenario');
  click(control('seat.1.number') as Element);
  await drawn();
  openDetailTab(DETAIL_TAB.computer);
  return opened;
}

describe("a plan's slots", () => {
  it('say which conditions a signal pick gave other numbers, with „Cofnij”', async () => {
    const { model, toasts } = await openPlan();
    click(planControl('conditions:0:slot:signal') as Element);
    click(entry('Róg') as Element);
    expect(model.main.script.computer[0]?.conditions.map((row) => row.slot)).toEqual([5, 0]);
    expect(toasts.at(-1)).toEqual({
      text: 'Wybór sygnału zmienił numery warunków: warunek 3 to teraz warunek 6, warunek 6 to teraz warunek 1.',
      action: 'Cofnij',
    });
  });

  it('open a list in a window named by what it picks for which line, and give the slot the keyboard back on Esc', async () => {
    const { history } = await openPlan();
    click(planControl('conditions:0:slot:signal') as Element);
    const window = document.querySelector('.editor-plan-window');
    expect([
      window?.querySelector('.on-window__title')?.textContent,
      window?.querySelector('.on-window__subtitle')?.textContent,
    ]).toEqual(['Wybierz: sygnał', 'warunek 3: reguły nadały temu graczowi sygnał żaden sygnał']);
    expect(window?.querySelector('.editor-dialog__foot')?.textContent).toBe('Nowy sygnał');
    // Esc closes a modal dialog natively.
    window?.closest('dialog')?.close();
    expect(document.querySelector('.editor-plan-window')).toBeNull();
    expect(document.activeElement).toBe(planControl('conditions:0:slot:signal'));
    expect(history.nextUndo).toBeNull();
  });

  it('write no step for a time confirmed as it shows, odd ticks kept', async () => {
    const { model, history } = await openPlan();
    click(planControl('conditions:1:slot:inactiveTicks') as Element);
    const field = document.querySelector<HTMLInputElement>('.editor-slot-menu input[type="text"]');
    expect(field?.value).toBe('8:53');
    field?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    expect(history.nextUndo).toBeNull();
    expect(model.main.script.computer[0]?.conditions[1]).toMatchObject({ inactiveTicks: 6400 });
  });
});
