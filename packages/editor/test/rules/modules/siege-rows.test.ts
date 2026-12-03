import { SIEGE_BOUNDS } from '@open-northland/data';
import type { ScriptDocument } from '@open-northland/map-format';
import { describe, expect, it } from 'vitest';
import { siegeOf } from '../../../src/rules/modules/siege.js';
import {
  addSiegeRow,
  deleteSiegeRow,
  setSiegeCell,
  siegeColumnBounds,
  siegeSoldierJob,
  siegeTableState,
} from '../../../src/rules/modules/siege-rows.js';
import { PEOPLE } from '../../fixtures/people.js';
import { siegeScript } from '../../fixtures/siege.js';
import { canonicalScript } from '../../support/canonical-script.js';

/** The fixture with two more seats that play no part. */
function roomyScript(): ScriptDocument {
  const script = siegeScript();
  return {
    ...script,
    seats: [
      ...script.seats,
      { seat: 6, control: 'computer', tribe: 'frank', color: 'grey' },
      { seat: 7, control: 'computer', tribe: 'frank', color: 'orange' },
    ],
  };
}

const launchTimes = (script: ScriptDocument) => siegeOf(script).attacks.launches.map((row) => row.atSeconds);

describe('siege tables', () => {
  it('adds a launch 10:00 after the last, of its size and without its notice', () => {
    const edit = addSiegeRow(siegeScript(), { table: 'launches' });
    expect(siegeOf(edit.script).attacks.launches.at(-1)).toEqual({
      landPeople: 20,
      ships: 1,
      atSeconds: 4200,
    });
    expect(edit.step).toEqual({ key: 'rules.addons.siege.steps.addLaunch', params: { n: 3 } });
    expect(canonicalScript(edit.script)).toStrictEqual(edit.script);
  });

  it('adds a target on the two lowest seats that play no part, or refuses one without them', () => {
    expect(addSiegeRow(siegeScript(), { table: 'targets' }).refused).toBe('noSeats');
    const edit = addSiegeRow(roomyScript(), { table: 'targets' });
    expect(siegeOf(edit.script).attacks.targets.at(-1)).toEqual({
      seat: 2,
      raider: 6,
      at: { hx: 5, hy: 3 },
    });
  });

  it('shares the men an attack sends on foot over its targets, and refuses a target past that share', () => {
    const script = roomyScript();
    expect(siegeColumnBounds(siegeOf(script), 'landPeople').max).toBe(SIEGE_BOUNDS.spawnMen);
    const three = addSiegeRow(script, { table: 'targets' }).script;
    expect(siegeColumnBounds(siegeOf(three), 'landPeople').max).toBe(333);
    const crowded = setSiegeCell(
      script,
      { table: 'waves', row: 0, column: 'landPeople', value: 400 },
      PEOPLE,
    ).script;
    expect(siegeTableState(crowded, { table: 'targets' }).addRefused).toBe('menCap');
  });

  it('records nothing for a cell that holds the value already', () => {
    const script = siegeScript();
    expect(
      setSiegeCell(script, { table: 'waves', row: 0, column: 'landPeople', value: 30 }, PEOPLE).script,
    ).toBe(script);
    expect(
      setSiegeCell(script, { table: 'targets', row: 0, column: 'march', value: { hx: 1, hy: 1 } }, PEOPLE)
        .script,
    ).toBe(script);
  });

  it('writes a soldier of the mix or of a tower as the weapon of the class picked, an unarmed one without', () => {
    const siege = siegeOf(siegeScript());
    expect(siege.soldierMix.map((row) => siegeSoldierJob(siege, row.weapon, PEOPLE))).toEqual([
      'soldier_sword_long',
      'soldier_bow_long',
    ]);
    const mix = { table: 'soldierMix', row: 0, column: 'job' } as const;
    const archers = setSiegeCell(siegeScript(), { ...mix, value: 'soldier_bow_short' }, PEOPLE).script;
    expect(siegeOf(archers).soldierMix[0]).toEqual({ weapon: 'bow_short', weight: 2 });
    const post = { table: 'towers', row: 0, column: 'job', value: 'soldier_unarmed' } as const;
    expect(siegeOf(setSiegeCell(archers, post, PEOPLE).script).towerGarrison?.posts).toEqual([{ count: 4 }]);
    // A job that is no soldier's changes nothing.
    expect(setSiegeCell(archers, { ...mix, value: 'carrier' }, PEOPLE).script).toBe(archers);
  });

  it('keeps the last row of a table that needs one; a target may lose every landing', () => {
    const one = deleteSiegeRow(siegeScript(), { table: 'soldierMix' }, 0).script;
    const refused = deleteSiegeRow(one, { table: 'soldierMix' }, 0);
    expect(refused.refused).toBe('last');
    expect(refused.script).toBe(one);
    const bare = deleteSiegeRow(siegeScript(), { table: 'landings', target: 0 }, 0);
    expect(siegeOf(bare.script).attacks.targets[0]).not.toHaveProperty('landings');
    expect(canonicalScript(bare.script)).toStrictEqual(bare.script);
    expect(bare.step.params).toEqual({ target: 1, n: 1 });
  });

  it('refuses a landing past the most ships a target takes', () => {
    let script = siegeScript();
    for (let more = 1; more < SIEGE_BOUNDS.ships; more++)
      script = addSiegeRow(script, { table: 'landings', target: 0 }).script;
    expect(addSiegeRow(script, { table: 'landings', target: 0 }).refused).toBe('full');
  });

  it('puts the launches back in order of time, and refuses a time another launch has', () => {
    const moved = setSiegeCell(
      siegeScript(),
      {
        table: 'launches',
        row: 0,
        column: 'atSeconds',
        value: 4000,
      },
      PEOPLE,
    );
    expect(launchTimes(moved.script)).toEqual([3600, 4000]);
    expect(siegeOf(moved.script).attacks.launches[0]?.notice).toEqual({ title: 't1' });
    const same = setSiegeCell(
      siegeScript(),
      { table: 'launches', row: 0, column: 'atSeconds', value: 3600 },
      PEOPLE,
    );
    expect(same.refused).toBe('sameTime');
  });

  it('refuses a launch after one at the longest time a schedule names', () => {
    const late = setSiegeCell(
      siegeScript(),
      {
        table: 'launches',
        row: 1,
        column: 'atSeconds',
        value: SIEGE_BOUNDS.seconds,
      },
      PEOPLE,
    ).script;
    expect(addSiegeRow(late, { table: 'launches' }).refused).toBe('lateLaunch');
  });

  it('moves a sea landing apart from the shore it lands on', () => {
    const edit = setSiegeCell(
      siegeScript(),
      {
        table: 'landings',
        target: 0,
        row: 0,
        column: 'sea',
        value: { hx: 2, hy: 3 },
      },
      PEOPLE,
    );
    expect(siegeOf(edit.script).attacks.targets[0]?.landings).toEqual([
      { spawn: { hx: 2, hy: 3 }, at: { hx: 1, hy: 0 } },
    ]);
  });
});
