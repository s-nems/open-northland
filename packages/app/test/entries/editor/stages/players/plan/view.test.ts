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

/** Seat 1's plan: soldiers of seat 7, which the map lacks, at slot 2; a delay at slot 4 counted from
 *  slot 2; one task defending area a1 while slot 2 holds. */
const PLANNED = {
  seats: [seatRow(0, 'blue', { type: 'human' }), seatRow(1, 'red')],
  places: [{ id: 'a1', kind: 'area', hx: 20, hy: 20, range: 4, label: 'Brama' }],
  computer: [
    {
      seat: 1,
      allDisabled: false,
      computerDisabled: false,
      disabledModules: [],
      conditions: [
        { slot: 2, kind: 'onNumberOfSoldiers', sticky: false, count: 5, player: 7 },
        {
          slot: 4,
          kind: 'onConditionChangeDelayed',
          sticky: false,
          source: 2,
          onActivation: true,
          delayTicks: 720,
        },
      ],
      tasks: [{ kind: 'defend', priority: 10, condition: 2, area: 'a1', min: 1, max: 4 }],
      unparsed: [],
    },
  ],
};
const planLine = (list: 'conditions' | 'actions', at: number) =>
  document.querySelector(`.editor-plan [data-line="${list}:${at}:line"]`);
const planControl = (key: string) =>
  document.querySelector<HTMLElement>(`.editor-plan [data-focus="${key}"]`);

describe('the computer plan', () => {
  it("shows on the tab „Komputer” of a computer seat's detail and reads its lines as sentences", async () => {
    await openPlayersStage(PLANNED, 'scenario');
    click(control('seat.0.number') as Element);
    openDetailTab(DETAIL_TAB.computer);
    // A person's seat has no plan: the tab says so.
    expect(document.querySelector('.editor-plan')?.closest('[hidden]')).not.toBeNull();
    expect(document.querySelector('.editor-players__pane:not([hidden]) > .editor-note')?.textContent).toBe(
      'Tym graczem nie steruje komputer, więc planu nie ma.',
    );
    // The open tab stays open for the next player.
    click(control('seat.1.number') as Element);
    await drawn();
    expect(document.querySelector('.editor-plan')?.closest('[hidden]')).toBeNull();
    // The flag the line leaves off is offered beside its words.
    expect(planLine('conditions', 0)?.querySelector('.editor-rule__text')?.textContent).toBe(
      'warunek 3: gracz 7 (nie ma na mapie) ma żołnierzy: co najmniej 5 raz spełniony, zostaje spełniony',
    );
    expect(planLine('actions', 0)?.textContent).toContain(
      'dopóki warunek 3: broń obszaru „Brama”, od 1 do 4 żołnierzy, waga 10',
    );
  });

  it('takes a pick as one undo step with the keyboard back on its slot, and refuses a removal a delay needs', async () => {
    const { model, history } = await openPlayersStage(PLANNED, 'scenario');
    const before = JSON.stringify(model.main.script);
    click(control('seat.1.number') as Element);
    await drawn();
    openDetailTab(DETAIL_TAB.computer);
    click(planControl('conditions:0:slot:player') as Element);
    const blue = [...document.querySelectorAll('.editor-slot-menu .editor-choices__entry')].find((entry) =>
      entry.textContent?.startsWith('gracz 0'),
    );
    click(blue as Element);
    expect(model.main.script.computer[0]?.conditions[0]).toMatchObject({ player: 0 });
    expect(document.activeElement).toBe(planControl('conditions:0:slot:player'));
    history.undo();
    expect(JSON.stringify(model.main.script)).toBe(before);
    await drawn();
    click(planControl('conditions:0:remove') as Element);
    expect(document.querySelector('.editor-plan .editor-fieldnote:not([hidden])')?.textContent).toBe(
      'Najpierw zmień warunki, które liczą czas od tego: warunek 5.',
    );
    expect(JSON.stringify(model.main.script)).toBe(before);
  });

  it("flips a line's flag as one undo step of Gracze, and an undo gives the plan back", async () => {
    const { model, history, stage } = await openPlayersStage(PLANNED, 'scenario');
    click(control('seat.1.number') as Element);
    await drawn();
    openDetailTab(DETAIL_TAB.computer);
    const before = JSON.stringify(model.main.script);
    const sentence = planLine('conditions', 0)?.textContent;
    const opened = history.state;
    click(planControl('conditions:0:flip:sticky') as Element);
    expect(model.main.script.computer[0]?.conditions[0]).toMatchObject({ sticky: true });
    expect([history.stepsTo(opened), history.nextUndo?.stage]).toEqual([1, 'players']);
    expect(planLine('conditions', 0)?.textContent).not.toBe(sentence);
    const step = history.undo();
    if (step === null) throw new Error('nothing to undo');
    stage.travelled(step.name);
    await drawn();
    expect(JSON.stringify(model.main.script)).toBe(before);
    expect(planLine('conditions', 0)?.textContent).toBe(sentence);
  });

  it('leads from a task to the condition it waits for and from a condition to the lines that use it, the trail back each time', async () => {
    const { trails } = await openPlayersStage(PLANNED, 'scenario');
    click(control('seat.1.number') as Element);
    await drawn();
    openDetailTab(DETAIL_TAB.computer);
    click(planControl('actions:0:remark:0') as Element);
    expect(document.activeElement).toBe(planControl('conditions:0:slot:label'));
    expect(trails.at(-1)?.label).toBe('warunek 3');
    trails.at(-1)?.back.run();
    expect(document.activeElement).toBe(planControl('actions:0:remark:0'));
    click(planControl('conditions:0:remark:0') as Element);
    const users = [...document.querySelectorAll('.editor-slot-menu .editor-choices__entry')];
    expect(users.map((user) => user.querySelector('span')?.textContent)).toEqual(['warunek 5', 'zadanie 1']);
    click(users[1] as Element);
    expect(document.activeElement).toBe(planControl('actions:0:slot:condition'));
    expect(trails.at(-1)?.label).toBe('zadanie 1');
  });
});
