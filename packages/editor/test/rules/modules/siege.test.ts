import { ScriptDocument } from '@open-northland/data/map-format';
import { describe, expect, it } from 'vitest';
import {
  blankSiege,
  setSiegeSeat,
  siegeOf,
  siegeRoles,
  siegeTimeline,
  switchSiege,
} from '../../../src/rules/modules/siege.js';
import { rulesScript } from '../../fixtures/rules.js';
import { SIEGE_CELLS, siegeScript } from '../../fixtures/siege.js';
import { canonicalScript } from '../../support/canonical-script.js';

const HOUR = 3600;

/** Each seat with a part and the part it plays. */
const parts = (script: ScriptDocument) =>
  [...siegeRoles(siegeOf(script))].map(([seat, role]) =>
    role.role === 'stronghold' ? [seat, role.role] : [seat, role.role, role.target],
  );

describe('siege', () => {
  it('switches off and back on with the values the form kept, the script as it was', () => {
    const script = siegeScript();
    const kept = siegeOf(script);
    const off = switchSiege(script, null);
    expect(off.script.modules.siege).toBeUndefined();
    expect(off.step.key).toBe('rules.addons.siege.steps.off');
    expect(switchSiege(off.script, kept).script).toEqual(script);
    expect(switchSiege(script, kept).script).toBe(script);
  });

  it('makes a new siege on the highest seat raiding the lowest from the next one down, in the middle of the map', () => {
    const siege = blankSiege(rulesScript(), SIEGE_CELLS);
    if (siege === null) throw new Error('no siege on three seats');
    expect(siege.stronghold).toMatchObject({ seat: 2, at: { hx: 3, hy: 2 } });
    expect(siege.tribe).toBe('frank');
    expect(siege.attacks.targets).toEqual([{ seat: 0, raider: 1, at: { hx: 3, hy: 2 } }]);
    const on = switchSiege(rulesScript(), siege).script;
    expect(canonicalScript(on)).toStrictEqual(on);
  });

  it('makes no siege on fewer seats than a stronghold, a target and its raider take', () => {
    const script = rulesScript();
    expect(blankSiege({ ...script, seats: script.seats.slice(0, 2) }, SIEGE_CELLS)).toBeNull();
  });

  it('swaps the parts of two seats when a seat that plays one takes the other', () => {
    const script = siegeScript();
    const swapped = setSiegeSeat(script, { role: 'stronghold' }, 3);
    expect(parts(swapped.script)).toEqual([
      [3, 'stronghold'],
      [0, 'target', 0],
      [5, 'raider', 0],
      [1, 'target', 1],
      [4, 'raider', 1],
    ]);
    expect(swapped.step).toEqual({ key: 'rules.addons.siege.steps.strongholdSeat', params: {} });
    const moved = setSiegeSeat(script, { role: 'target', target: 1 }, 2);
    expect(siegeOf(moved.script).attacks.targets[1]?.seat).toBe(2);
    expect(moved.step.params).toEqual({ n: 2 });
    expect(canonicalScript(swapped.script)).toStrictEqual(swapped.script);
  });

  it("refuses a swap that would break the seats' rules of an imported siege", () => {
    // An imported siege may target its own stronghold seat; a raider swapped onto it would raid a target.
    const script = siegeScript();
    const siege = siegeOf(script);
    const imported = ScriptDocument.parse({
      ...script,
      modules: { siege: { ...siege, stronghold: { ...siege.stronghold, seat: 0 } } },
    });
    const refused = setSiegeSeat(imported, { role: 'stronghold' }, 3);
    expect(refused.refused).toBe('roles');
    expect(refused.script).toBe(imported);
  });

  it('lists the launches of the timeline, then the repeats after the last, cycling the waves', () => {
    const marks = siegeTimeline(siegeOf(siegeScript()), 2 * HOUR);
    expect(marks.map((mark) => [mark.atSeconds, mark.landPeople, mark.repeat])).toEqual([
      [1800, 10, false],
      [3600, 20, false],
      [4800, 30, true],
      [6000, 40, true],
      [7200, 30, true],
    ]);
  });
});
