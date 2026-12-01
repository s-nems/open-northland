// @vitest-environment jsdom

import { ComputerSwitch } from '@open-northland/data/map-format';
import { describe, expect, it } from 'vitest';
import { seatRow } from '../../../../../../../editor/test/fixtures/players.js';
import {
  click,
  control,
  DETAIL_TAB,
  openDetailTab,
  openPlayersStage,
  selectSeat,
  usePlayersStageDom,
} from '../../../../../support/players-stage.js';

usePlayersStageDom();

const PLANNED = {
  seats: [seatRow(0, 'blue', { type: 'human' }), seatRow(1, 'red')],
  computer: [
    {
      seat: 1,
      allDisabled: false,
      computerDisabled: false,
      disabledModules: [],
      conditions: [],
      tasks: [],
      unparsed: [],
    },
  ],
};

const isOn = (key: string) => control(key)?.getAttribute('aria-checked') === 'true';
const plan = (opened: Awaited<ReturnType<typeof openPlayersStage>>) => opened.model.main.script.computer[0];

describe("the plan's switches", () => {
  it('each is on while the computer does what it names, and writes the flag that turns that off', async () => {
    const opened = await openPlayersStage(PLANNED, 'scenario');
    selectSeat(1);
    openDetailTab(DETAIL_TAB.computer);
    const modules = ComputerSwitch.options;
    expect(['plan.plays', 'plan.develops', ...modules.map((id) => `plan.module.${id}`)].map(isOn)).toEqual(
      Array.from({ length: modules.length + 2 }, () => true),
    );
    for (const module of modules) {
      click(control(`plan.module.${module}`) as Element);
      expect({ module, on: isOn(`plan.module.${module}`), off: plan(opened)?.disabledModules }).toEqual({
        module,
        on: false,
        off: [module],
      });
      click(control(`plan.module.${module}`) as Element);
      expect({ module, on: isOn(`plan.module.${module}`), off: plan(opened)?.disabledModules }).toEqual({
        module,
        on: true,
        off: [],
      });
    }
    click(control('plan.develops') as Element);
    expect([isOn('plan.develops'), plan(opened)?.computerDisabled, plan(opened)?.allDisabled]).toEqual([
      false,
      true,
      false,
    ]);
    // What the computer does on its own shows off under the switch that is off, and cannot be pressed.
    expect([
      isOn('plan.module.military'),
      control('plan.module.military')?.getAttribute('aria-disabled'),
    ]).toEqual([false, 'true']);
    click(control('plan.module.military') as Element);
    expect(plan(opened)?.disabledModules).toEqual([]);
    click(control('plan.develops') as Element);
    click(control('plan.plays') as Element);
    expect([isOn('plan.plays'), isOn('plan.develops'), plan(opened)]).toMatchObject([
      false,
      false,
      { allDisabled: true, computerDisabled: false },
    ]);
  });

  it("say where idle soldiers without a post go: where the computer's army posts them, else the centre", async () => {
    const { model } = await openPlayersStage(PLANNED, 'scenario');
    selectSeat(1);
    openDetailTab(DETAIL_TAB.computer);
    expect(control('plan.post')?.textContent).toBe('tam, gdzie postawi je komputer');
    click(control('plan.module.military') as Element);
    expect(model.main.script.computer[0]?.disabledModules).toEqual(['military']);
    expect(control('plan.post')?.textContent).toBe('w środku osady');
  });

  it('„Pokaż na mapie” beside the post frames its area and makes no step', async () => {
    const area = { id: 'a1', kind: 'area', hx: 2, hy: 2, range: 1, label: 'Obóz' };
    const posted = {
      ...PLANNED,
      places: [area],
      computer: [{ ...PLANNED.computer[0], defaultPosition: 'a1' }],
    };
    const { history, planMap } = await openPlayersStage(posted, 'scenario');
    selectSeat(1);
    openDetailTab(DETAIL_TAB.computer);
    const show = control('plan.post.show') as HTMLButtonElement;
    expect(show.getAttribute('aria-label')).toBe('Pokaż na mapie: Obóz');
    const step = history.nextUndo;
    click(show);
    expect(planMap.placesShown()).toMatchObject([{ kind: 'nodes', box: { x0: 1, x1: 3 } }]);
    expect(history.nextUndo).toBe(step);
  });
});
