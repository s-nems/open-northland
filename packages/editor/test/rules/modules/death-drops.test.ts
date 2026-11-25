import { describe, expect, it } from 'vitest';
import {
  blankDeathDrops,
  setWithheldSeat,
  switchDeathDrops,
} from '../../../src/rules/modules/death-drops.js';
import { switchModule } from '../../../src/rules/modules/module.js';
import { modulesScript } from '../../fixtures/modules.js';
import { rulesScript } from '../../fixtures/rules.js';
import { canonicalScript } from '../../support/canonical-script.js';

describe('death drops and the start without an army', () => {
  it("withhold the computer's seats' drops at first, and the last seat stays", () => {
    const script = { ...rulesScript(), modules: {} };
    const drops = blankDeathDrops(script);
    expect(drops).toEqual({ withheldSeats: [1, 2] });
    const only = { ...script, seats: script.seats.filter((seat) => seat.type === 'human') };
    expect(blankDeathDrops(only)).toEqual({ withheldSeats: [0] });
    const on = switchDeathDrops(script, drops);
    expect(setWithheldSeat(on.script, 0, true).script.modules.deathDrops?.withheldSeats).toEqual([0, 1, 2]);
    const one = setWithheldSeat(on.script, 1, false);
    expect(setWithheldSeat(one.script, 2, false).refused).toBe('last');
    expect(canonicalScript(one.script)).toStrictEqual(one.script);
  });

  it('switch the start without an army off and on as an empty module', () => {
    const script = modulesScript();
    const off = switchModule(script, 'demobilizedStart', null);
    expect(off.script.modules.demobilizedStart).toBeUndefined();
    expect(off.step.key).toBe('rules.addons.demobilizedStart.steps.off');
    expect(switchModule(off.script, 'demobilizedStart', {}).script).toEqual(script);
  });
});
