// @vitest-environment jsdom

import { conditionRef } from '@open-northland/map-format';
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
} from '../../../../support/players-stage.js';

usePlayersStageDom();

/** Seat 1's plan: a condition waiting for the unnamed signal at slot 2, a timer `c5`, and the map's
 *  signal „Róg” at slot 5. */
const SIGNALLED = {
  seats: [seatRow(0, 'blue', { control: 'human' }), seatRow(1, 'red')],
  signals: [{ id: 'sg5', label: 'Róg' }, { id: 'sg2' }],
  computer: [
    {
      seat: 1,
      conditions: [
        { kind: 'signalRaised', signal: 'sg2' },
        { id: 'c5', kind: 'timerCycle', delaySeconds: 0, onSeconds: 60, offSeconds: 533 },
      ],
      tasks: [],
    },
  ],
};
const planControl = (key: string) =>
  document.querySelector<HTMLElement>(`.editor-plan [data-focus="${key}"]`);
const entry = (text: string) =>
  [...document.querySelectorAll('.editor-plan-window .editor-choices__entry')].find((each) =>
    each.textContent?.startsWith(text),
  );

async function openPlan(fields: Readonly<Record<string, unknown>> = SIGNALLED) {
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
    const { script } = model.main;
    expect(script.computer[0]?.conditions.map(conditionRef)).toEqual(['sg5', 'c0']);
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
    ]).toEqual(['Wybierz: sygnał', 'warunek 3: reguły nadały temu graczowi sygnał nr 2']);
    expect(window?.querySelector('.editor-dialog__foot')?.textContent).toBe('Nowy sygnał');
    // Esc closes a modal dialog natively.
    window?.closest('dialog')?.close();
    expect(document.querySelector('.editor-plan-window')).toBeNull();
    expect(document.activeElement).toBe(planControl('conditions:0:slot:signal'));
    expect(history.nextUndo).toBeNull();
  });

  it('make a counter for a counter slot on a map without one, named in a dialog, in one undo step', async () => {
    const unfilled = { id: 'c1', kind: 'counterIs', counter: null, comparison: 'atLeast', value: 3 };
    const { model, history } = await openPlan({
      ...SIGNALLED,
      computer: [{ seat: 1, conditions: [unfilled], tasks: [] }],
    });
    click(planControl('conditions:0:slot:counter') as Element);
    const make = [...document.querySelectorAll('.editor-plan-window button')].find(
      (each) => each.textContent === 'Nowy licznik',
    );
    click(make as Element);
    const field = document.querySelector<HTMLInputElement>('dialog input');
    if (field === null) throw new Error('no name field');
    expect(field.value).toBe('Licznik 1');
    field.value = 'Fale';
    field.dispatchEvent(new Event('input'));
    field.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    const { script } = model.main;
    expect(script.counters).toEqual([{ id: 'ct1', label: 'Fale', start: 0 }]);
    expect(script.computer[0]?.conditions[0]).toMatchObject({ kind: 'counterIs', counter: 'ct1' });
    history.undo();
    expect(model.main.script.counters).toBeUndefined();
    expect(model.main.script.computer[0]?.conditions[0]).toMatchObject({ counter: null });
  });

  it('keep the last part a task switches, saying why under its words', async () => {
    const [plan] = SIGNALLED.computer;
    const switching = { kind: 'setParts', condition: 'c5', parts: ['military'], on: false };
    const { model, history } = await openPlan({ ...SIGNALLED, computer: [{ ...plan, tasks: [switching] }] });
    click(planControl('actions:0:slot:parts') as Element);
    const military = [...document.querySelectorAll('.editor-slot-menu button')].find(
      (each) => each.textContent === 'wojsko',
    );
    click(military as Element);
    const said = document.querySelector<HTMLElement>('.editor-slot-menu [role="status"]');
    expect([said?.hidden, said?.textContent]).toEqual([
      false,
      'Zadanie przełącza co najmniej jedną część komputera.',
    ]);
    expect(model.main.script.computer[0]?.tasks[0]).toMatchObject({ parts: ['military'] });
    expect(history.nextUndo).toBeNull();
  });

  it('show a time in minutes and seconds, and write no step for one confirmed as it shows', async () => {
    const { model, history } = await openPlan();
    click(planControl('conditions:1:slot:offSeconds') as Element);
    const field = document.querySelector<HTMLInputElement>('.editor-slot-menu input[type="text"]');
    expect(field?.value).toBe('8:53');
    field?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    expect(history.nextUndo).toBeNull();
    expect(model.main.script.computer[0]?.conditions[1]).toMatchObject({ offSeconds: 533 });
  });
});
