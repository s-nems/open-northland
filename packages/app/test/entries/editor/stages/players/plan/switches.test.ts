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
  seats: [seatRow(0, 'blue', { control: 'human' }), seatRow(1, 'red')],
  computer: [
    {
      seat: 1,
      conditions: [],
      tasks: [],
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
      expect({ module, on: isOn(`plan.module.${module}`), off: plan(opened)?.switchedOff }).toEqual({
        module,
        on: false,
        off: [module],
      });
      click(control(`plan.module.${module}`) as Element);
      expect({ module, on: isOn(`plan.module.${module}`), off: plan(opened)?.switchedOff }).toEqual({
        module,
        on: true,
        off: undefined,
      });
    }
    click(control('plan.develops') as Element);
    expect([isOn('plan.develops'), plan(opened)?.planOnly, plan(opened)?.disabled]).toEqual([
      false,
      true,
      undefined,
    ]);
    // What the computer does on its own shows off under the switch that is off, and cannot be pressed.
    expect([
      isOn('plan.module.military'),
      control('plan.module.military')?.getAttribute('aria-disabled'),
    ]).toEqual([false, 'true']);
    click(control('plan.module.military') as Element);
    expect(plan(opened)?.switchedOff).toBeUndefined();
    click(control('plan.develops') as Element);
    click(control('plan.plays') as Element);
    expect([isOn('plan.plays'), isOn('plan.develops'), plan(opened)?.disabled]).toEqual([false, false, true]);
    expect(plan(opened)).not.toHaveProperty('planOnly');
  });

  it("say where idle soldiers without a post go: where the computer's army posts them, else the centre", async () => {
    const { model } = await openPlayersStage(PLANNED, 'scenario');
    selectSeat(1);
    openDetailTab(DETAIL_TAB.computer);
    expect(control('plan.post')?.textContent).toBe('tam, gdzie postawi je komputer');
    click(control('plan.module.military') as Element);
    expect(model.main.script.computer[0]?.switchedOff).toEqual(['military']);
    expect(control('plan.post')?.textContent).toBe('w środku osady');
  });

  it('„Pokaż na mapie” beside the post frames its area and makes no step', async () => {
    const area = { id: 'a1', kind: 'area', hx: 2, hy: 2, range: 1, label: 'Obóz' };
    const posted = {
      ...PLANNED,
      places: [area],
      computer: [{ ...PLANNED.computer[0], idleArea: 'a1' }],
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
