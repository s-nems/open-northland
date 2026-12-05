// @vitest-environment jsdom

import { describe, expect, it } from 'vitest';
import { seatRow } from '../../../../../../editor/test/fixtures/players.js';
import { pickOption } from '../../../support/line-options.js';
import {
  click,
  control,
  DETAIL_TAB,
  drawn,
  openDetailTab,
  openPlayersStage,
  usePlayersStageDom,
} from '../../../support/players-stage.js';

usePlayersStageDom();

/** Seat 1's plan: soldiers of seat 7, which the map lacks, as `c2`; a delay `c4` counted from `c2`; a
 *  task defending area a1 while `c2` holds, and one while `c4` holds. */
const PLANNED = {
  seats: [seatRow(0, 'blue', { control: 'human' }), seatRow(1, 'red')],
  places: [{ id: 'a1', kind: 'area', hx: 20, hy: 20, range: 4, label: 'Brama' }],
  computer: [
    {
      seat: 1,
      conditions: [
        { id: 'c2', kind: 'soldierCount', count: 5, seat: 7 },
        {
          id: 'c4',
          kind: 'delayedChange',
          of: 'c2',
          delaySeconds: 60,
        },
      ],
      tasks: [
        { kind: 'defend', weight: 10, condition: 'c2', area: 'a1', soldiers: { min: 1, max: 4 } },
        { kind: 'defend', weight: 10, condition: 'c4', area: 'a1', soldiers: { min: 1, max: 4 } },
      ],
    },
  ],
};
const planLine = (list: 'conditions' | 'actions', at: number) =>
  document.querySelector(`.editor-plan [data-line="${list}:${at}:line"]`);
const detailTabs = () => [...document.querySelectorAll<HTMLElement>('.editor-players__detail .on-tab')];
const openTab = () => detailTabs().findIndex((tab) => tab.getAttribute('aria-selected') === 'true');
const planControl = (key: string) =>
  document.querySelector<HTMLElement>(`.editor-plan [data-focus="${key}"]`);

describe('the computer plan', () => {
  it("shows on three tabs of a computer seat's detail, the lines' tabs with their counts, and reads a line as a sentence", async () => {
    await openPlayersStage(PLANNED, 'scenario');
    click(control('seat.0.number') as Element);
    openDetailTab(DETAIL_TAB.computer);
    // A person's seat has no plan: „Komputer” says so, and the tabs of its lines are away.
    expect(document.querySelector('.editor-plan')?.closest('[hidden]')).not.toBeNull();
    expect(document.querySelector('.editor-players__pane:not([hidden]) > .editor-note')?.textContent).toBe(
      'Tym graczem nie steruje komputer, więc planu nie ma.',
    );
    expect(detailTabs().map((tab) => tab.hidden)).toEqual([false, false, false, true, true]);
    // The open tab stays open for the next player.
    click(control('seat.1.number') as Element);
    await drawn();
    expect(document.querySelector('.editor-plan')?.closest('[hidden]')).toBeNull();
    expect(detailTabs().map((tab) => tab.textContent)).toEqual([
      'Gracz',
      'Start',
      'Komputer',
      'Warunki2',
      'Zadania2',
    ]);
    openDetailTab(DETAIL_TAB.conditions);
    expect(planLine('conditions', 0)?.querySelector('.editor-rule__text')?.textContent).toBe(
      'warunek 3: gracz 7 (nie ma na mapie) ma żołnierzy: co najmniej 5',
    );
    openDetailTab(DETAIL_TAB.tasks);
    expect(planLine('actions', 0)?.querySelector('.editor-rule__text')?.textContent).toBe(
      'dopóki warunek 3: broń obszaru „Brama”, od 1 do 4 żołnierzy, waga 10',
    );
  });

  it('takes a pick as one undo step with the keyboard back on its slot, and a removal empties what named the row', async () => {
    const { model, history } = await openPlayersStage(PLANNED, 'scenario');
    const before = JSON.stringify(model.main.script);
    click(control('seat.1.number') as Element);
    await drawn();
    openDetailTab(DETAIL_TAB.conditions);
    click(planControl('conditions:0:slot:seat') as Element);
    const blue = [...document.querySelectorAll('.editor-plan-window .editor-choices__entry')].find((entry) =>
      entry.textContent?.startsWith('gracz 0'),
    );
    click(blue as Element);
    expect(model.main.script.computer[0]?.conditions[0]).toMatchObject({ seat: 0 });
    expect(document.activeElement).toBe(planControl('conditions:0:slot:seat'));
    history.undo();
    expect(JSON.stringify(model.main.script)).toBe(before);
    await drawn();
    click(planControl('conditions:0:remove') as Element);
    const [plan] = model.main.script.computer;
    expect(plan?.conditions).toEqual([{ id: 'c4', kind: 'delayedChange', of: null, delaySeconds: 60 }]);
    expect(plan?.tasks.map((task) => task.condition)).toEqual([null, 'c4']);
    history.undo();
    expect(JSON.stringify(model.main.script)).toBe(before);
  });

  it('shows an option that is off as an icon without words, and writes a press as one undo step of Gracze', async () => {
    const { model, history, stage } = await openPlayersStage(PLANNED, 'scenario');
    click(control('seat.1.number') as Element);
    await drawn();
    openDetailTab(DETAIL_TAB.conditions);
    const before = JSON.stringify(model.main.script);
    const sentence = planLine('conditions', 0)?.querySelector('.editor-rule__text')?.textContent;
    const toggle = () => planControl('conditions:0:flip:sticky');
    expect([toggle()?.getAttribute('aria-pressed'), toggle()?.textContent]).toEqual(['false', '']);
    const opened = history.state;
    click(toggle() as Element);
    expect(model.main.script.computer[0]?.conditions[0]).toMatchObject({ sticky: true });
    expect([history.stepsTo(opened), history.nextUndo?.stage]).toEqual([1, 'players']);
    // The option names itself while on, at the line's end; the sentence stays as it read.
    expect([toggle()?.getAttribute('aria-pressed'), toggle()?.textContent]).toEqual(['true', 'na stałe']);
    expect(document.activeElement).toBe(toggle());
    expect(planLine('conditions', 0)?.querySelector('.editor-rule__text')?.textContent).toBe(sentence);
    const step = history.undo();
    if (step === null) throw new Error('nothing to undo');
    stage.travelled(step.name);
    await drawn();
    expect(JSON.stringify(model.main.script)).toBe(before);
    expect(toggle()?.getAttribute('aria-pressed')).toBe('false');
  });

  it('goes from a condition one row uses straight to that row, on its tab, with the trail back', async () => {
    const { trails } = await openPlayersStage(PLANNED, 'scenario');
    click(control('seat.1.number') as Element);
    await drawn();
    openDetailTab(DETAIL_TAB.conditions);
    click(planControl('conditions:1:mark:uses') as Element);
    expect(document.querySelector('.editor-plan-window .editor-choices__entry')).toBeNull();
    expect(openTab()).toBe(DETAIL_TAB.tasks);
    expect(document.activeElement).toBe(planControl('actions:1:slot:condition'));
    // The line it lands on is outlined, so a mouse user sees it while it stood in view already.
    expect(document.activeElement?.closest('[data-line]')?.hasAttribute('data-flash')).toBe(true);
    expect(trails.at(-1)?.label).toBe('zadanie 2');
    trails.at(-1)?.back.run();
    expect(openTab()).toBe(DETAIL_TAB.conditions);
    expect(document.activeElement).toBe(planControl('conditions:1:mark:uses'));
  });

  it('lists the rows of a condition several use, and leads from a task to the condition it waits for', async () => {
    const { trails } = await openPlayersStage(PLANNED, 'scenario');
    click(control('seat.1.number') as Element);
    await drawn();
    openDetailTab(DETAIL_TAB.conditions);
    click(planControl('conditions:0:mark:uses') as Element);
    const users = [...document.querySelectorAll('.editor-plan-window .editor-choices__entry')];
    expect(users.map((user) => user.querySelector('span')?.textContent)).toEqual(['warunek 5', 'zadanie 1']);
    click(users[1] as Element);
    expect(openTab()).toBe(DETAIL_TAB.tasks);
    expect(document.activeElement).toBe(planControl('actions:0:slot:condition'));
    expect(trails.at(-1)?.label).toBe('zadanie 1');
    click(planControl('actions:0:lead:condition') as Element);
    expect(openTab()).toBe(DETAIL_TAB.conditions);
    expect(document.activeElement).toBe(planControl('conditions:0:slot:label'));
    expect(trails.at(-1)?.label).toBe('warunek 3');
    trails.at(-1)?.back.run();
    expect(document.activeElement).toBe(planControl('actions:0:lead:condition'));
  });

  it('moves a line one place with Alt and an arrow, the keyboard staying on its control, and puts a new line under the keyboard at the part to fill in', async () => {
    const { model } = await openPlayersStage(PLANNED, 'scenario');
    click(control('seat.1.number') as Element);
    await drawn();
    openDetailTab(DETAIL_TAB.tasks);
    const remove = planControl('actions:0:remove') as HTMLElement;
    remove.focus();
    remove.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', altKey: true, bubbles: true }));
    expect(model.main.script.computer[0]?.tasks.map((task) => task.condition)).toEqual(['c4', 'c2']);
    expect(document.activeElement).toBe(planControl('actions:1:remove'));
    click(planControl('actions:add') as Element);
    const attack = [...document.querySelectorAll('.editor-plan-window .editor-choices__entry')].find(
      (entry) => entry.textContent?.startsWith('Atak na obszar'),
    );
    click(attack as Element);
    expect(model.main.script.computer[0]?.tasks).toHaveLength(3);
    expect(document.activeElement).toBe(planControl('actions:2:slot:condition'));
  });

  it('names a task from the part its line offers, one undo step, and takes the name off again', async () => {
    const { model, history } = await openPlayersStage(PLANNED, 'scenario');
    click(control('seat.1.number') as Element);
    await drawn();
    openDetailTab(DETAIL_TAB.tasks);
    const before = JSON.stringify(model.main.script);
    const name = (typed: string): void => {
      const field = document.querySelector<HTMLInputElement>('.editor-slot-menu__input--text');
      if (field === null) throw new Error('no name field');
      field.value = typed;
      field.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    };
    pickOption('actions:0', 'Nazwij to zadanie');
    name('Straż bramy');
    expect(model.main.script.computer[0]?.tasks[0]?.label).toBe('Straż bramy');
    await drawn();
    expect(planLine('actions', 0)?.querySelector('.editor-rule__text')?.textContent).toBe(
      'Straż bramy: dopóki warunek 3: broń obszaru „Brama”, od 1 do 4 żołnierzy, waga 10',
    );
    history.undo();
    expect(JSON.stringify(model.main.script)).toBe(before);
    history.redo();
    await drawn();
    click(planControl('actions:0:slot:label') as Element);
    name('');
    expect(model.main.script.computer[0]?.tasks[0]).not.toHaveProperty('label');
  });

  it("takes a task's typed name with Tab as with Enter, and leaves an untouched one with Tab", async () => {
    const { model } = await openPlayersStage(PLANNED, 'scenario');
    click(control('seat.1.number') as Element);
    await drawn();
    openDetailTab(DETAIL_TAB.tasks);
    const tab = (typed: string | null): void => {
      const field = document.querySelector<HTMLInputElement>('.editor-slot-menu__input--text');
      if (field === null) throw new Error('no name field');
      if (typed !== null) field.value = typed;
      field.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true }));
    };
    pickOption('actions:0', 'Nazwij to zadanie');
    tab('Straż bramy');
    expect(model.main.script.computer[0]?.tasks[0]?.label).toBe('Straż bramy');
    await drawn();
    click(planControl('actions:0:slot:label') as Element);
    tab(null);
    expect(document.querySelector('.editor-slot-menu__input--text')).toBeNull();
    expect(document.activeElement).toBe(planControl('actions:0:slot:label'));
  });
});
