// @vitest-environment jsdom

import { describe, expect, it } from 'vitest';
import { seatRow } from '../../../../../../../editor/test/fixtures/players.js';
import {
  click,
  control,
  drawn,
  openPlayersStage,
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

describe("the plan's switches", () => {
  it("say where idle soldiers without a post go: where the computer's army posts them, else the centre", async () => {
    const { model } = await openPlayersStage(PLANNED, 'scenario');
    click(control('seat.1.number') as Element);
    await drawn();
    click(control('detail.plan') as Element);
    expect(control('plan.post')?.textContent).toBe('tam, gdzie postawi je komputer');
    click(control('plan.module.military') as Element);
    expect(model.main.script.computer[0]?.disabledModules).toEqual(['military']);
    expect(control('plan.post')?.textContent).toBe('w środku osady');
  });
});
