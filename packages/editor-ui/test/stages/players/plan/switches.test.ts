// @vitest-environment jsdom

import { ComputerSwitch } from '@open-northland/map-format';
import { describe, expect, it } from 'vitest';
import { seatRow } from '../../../../../editor/test/fixtures/players.js';
import {
  click,
  control,
  DETAIL_TAB,
  openDetailTab,
  openPlayersStage,
  selectSeat,
  usePlayersStageDom,
} from '../../../support/players-stage.js';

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
});
