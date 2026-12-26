// @vitest-environment jsdom

import { describe, expect, it } from 'vitest';
import { seatRow } from '../../../../../../editor/test/fixtures/players.js';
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

async function openPlan(fields: Readonly<Record<string, unknown>> = SIGNALLED) {
  const opened = await openPlayersStage(fields, 'scenario');
  click(control('seat.1.number') as Element);
  await drawn();
  openDetailTab(DETAIL_TAB.computer);
  return opened;
}

describe("a plan's slots", () => {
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

  it('close on a time they refused once another stage opens', async () => {
    const { stage } = await openPlan();
    click(planControl('conditions:1:slot:onSeconds') as Element);
    const field = document.querySelector<HTMLInputElement>('.editor-slot-menu input');
    if (field === null) throw new Error('no field');
    field.value = 'później';
    control('seat.0.number')?.focus();
    expect(stage.openPopover()).toBeDefined();
    stage.left();
    expect(stage.openPopover()).toBeUndefined();
  });
});
