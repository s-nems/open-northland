import { GEAR_SCHEDULE_BOUNDS } from '@open-northland/data/map-format';
import { describe, expect, it } from 'vitest';
import { createHistory } from '../../../src/history/index.js';
import { saveDocuments } from '../../../src/io/index.js';
import {
  addGearGood,
  addGearRow,
  addWeaponUpgrade,
  blankGearSchedule,
  deleteGearRow,
  type GearSchedule,
  setGearCell,
  setGearNotice,
  setGearSeat,
  switchGearSchedule,
} from '../../../src/rules/modules/gear.js';
import { commitScriptAndTextsEdit } from '../../../src/rules/script/edit.js';
import { modulesScript } from '../../fixtures/modules.js';
import { openWithScript, rulesScript } from '../../fixtures/rules.js';
import { canonicalScript } from '../../support/canonical-script.js';

const SAVED = { release: '0.9.1', at: '2026-11-02T10:00:00Z' };
const gearOf = (edit: { readonly script: ReturnType<typeof modulesScript> }): GearSchedule => {
  const gear = edit.script.modules.gearSchedule;
  if (gear === undefined) throw new Error('no gear schedule');
  return gear;
};

describe('gear schedule', () => {
  it("gives a new schedule to the computer's seats: leather armour at 1:00:00", () => {
    const script = { ...rulesScript(), modules: {} };
    const gear = blankGearSchedule(script);
    expect(gear).toEqual({
      seats: [1, 2],
      steps: [
        {
          atSeconds: 3600,
          grants: [{ goods: ['armor_leather'], chancePct: 100, extraChancePct: 0 }],
        },
      ],
    });
    const on = switchGearSchedule(script, gear).script;
    expect(canonicalScript(on)).toStrictEqual(on);
    expect(blankGearSchedule({ ...script, seats: [] })).toBeNull();
  });

  it('lists a seat in its ascending place and keeps the last seat', () => {
    const script = modulesScript();
    expect(gearOf(setGearSeat(script, 0, true)).seats).toEqual([0, 1, 2]);
    expect(setGearSeat(script, 0, false).script).toBe(script);
    const one = setGearSeat(script, 1, false);
    expect(gearOf(one).seats).toEqual([2]);
    expect(one.step).toEqual({ key: 'rules.addons.gearSchedule.steps.deleteSeat', params: { seat: 1 } });
    expect(setGearSeat(one.script, 2, false).refused).toBe('last');
  });

  it('repeats the last step 15:00 later without its notice, and puts a retimed step in order', () => {
    const script = modulesScript();
    const added = addGearRow(script, { table: 'steps' });
    expect(gearOf(added).steps[2]).toEqual({ ...gearOf(added).steps[1], atSeconds: 7200 });
    expect(gearOf(addGearRow(script, { table: 'grants', step: 0 })).steps[0]?.grants?.[2]).toEqual({
      goods: ['shoes'],
      chancePct: 100,
      extraChancePct: 0,
    });
    const retimed = setGearCell(script, { table: 'steps', row: 1, column: 'atSeconds', value: 600 });
    expect(gearOf(retimed).steps.map((step) => step.atSeconds)).toEqual([600, 3600]);
    expect(setGearCell(script, { table: 'steps', row: 1, column: 'atSeconds', value: 3600 }).refused).toBe(
      'sameTime',
    );
    const late = setGearCell(script, {
      table: 'steps',
      row: 1,
      column: 'atSeconds',
      value: GEAR_SCHEDULE_BOUNDS.seconds,
    });
    expect(addGearRow(late.script, { table: 'steps' }).refused).toBe('lateStep');
    expect(canonicalScript(retimed.script)).toStrictEqual(retimed.script);
  });

  it('keeps the last step, the last good of a grant and what a step would give nothing without', () => {
    const script = modulesScript();
    const one = deleteGearRow(script, { table: 'steps' }, 0);
    expect(deleteGearRow(one.script, { table: 'steps' }, 0).refused).toBe('last');
    expect(deleteGearRow(one.script, { table: 'grants', step: 0 }, 0).refused).toBe('givesNothing');
    expect(deleteGearRow(script, { table: 'goods', step: 0, grant: 1 }, 0).refused).toBe('last');
    const bare = deleteGearRow(script, { table: 'upgrades', step: 0 }, 0);
    expect(gearOf(bare).steps[0]).not.toHaveProperty('weaponUpgrades');
    expect(canonicalScript(bare.script)).toStrictEqual(bare.script);
  });

  it('adds a good once, sets chances within their bounds and records no step for a value held', () => {
    const script = modulesScript();
    expect(gearOf(addGearGood(script, 0, 1, 'boots_x')).steps[0]?.grants?.[1]?.goods).toEqual([
      'shoes',
      'boots_x',
    ]);
    expect(addGearGood(script, 0, 1, 'shoes').script).toBe(script);
    const cell = { table: 'grants', step: 1, row: 0, column: 'chancePct' } as const;
    expect(gearOf(setGearCell(script, { ...cell, value: 1 })).steps[1]?.grants?.[0]?.chancePct).toBe(1);
    expect(setGearCell(script, { ...cell, value: 50 }).script).toBe(script);
    expect(() => setGearCell(script, { ...cell, value: 0 })).toThrow(RangeError);
    const upgrade = setGearCell(script, {
      table: 'upgrades',
      step: 0,
      row: 0,
      column: 'to',
      value: 'spear_iron',
    });
    expect(upgrade.script).toBe(script);
  });

  it("writes a step's notice into the map's texts as one undo step with the script", () => {
    const { model, stored } = openWithScript(modulesScript());
    const history = createHistory();
    const edit = setGearNotice(model.main.script, model.main.strings, 1, 'title', 'pol', ' Zbroje! ');
    expect(gearOf(edit).steps[1]?.notice).toEqual({ title: 't2' });
    expect(edit.step).toEqual({ key: 'rules.addons.gearSchedule.steps.stepNotice', params: { n: 2 } });
    commitScriptAndTextsEdit(model, history, edit);
    expect(model.main.strings.texts.t2).toEqual({ pol: 'Zbroje!' });
    history.undo();
    expect(saveDocuments(model, model.edited(0), stored, SAVED).writes).toEqual([]);
  });

  it('brings back an emptied notice with its second line when its title is written again', () => {
    const { model } = openWithScript(modulesScript());
    const history = createHistory();
    commitScriptAndTextsEdit(
      model,
      history,
      setGearNotice(model.main.script, model.main.strings, 0, 'description', 'pol', 'Miecze'),
    );
    const kept = gearOf({ script: model.main.script }).steps[0]?.notice;
    const emptied = setGearNotice(model.main.script, model.main.strings, 0, 'title', 'pol', '');
    expect(gearOf(emptied).steps[0]?.notice).toBeUndefined();
    commitScriptAndTextsEdit(model, history, emptied);
    const again = setGearNotice(model.main.script, model.main.strings, 0, 'title', 'pol', 'Znowu', kept);
    expect(gearOf(again).steps[0]?.notice).toEqual({ title: 't1', description: 't2' });
    expect(again.records.get('t1')?.after).toEqual({ pol: 'Znowu' });
  });

  it('refuses a weapon upgrade that gives the weapon it takes or takes one another upgrade takes', () => {
    const script = modulesScript();
    const cell = { table: 'upgrades', step: 0, row: 0, column: 'to' } as const;
    expect(setGearCell(script, { ...cell, value: 'spear_wooden' }).refused).toBe('sameWeapon');
    expect(addWeaponUpgrade(script, 0, { from: 'spear_wooden', to: 'sword_long' }).refused).toBe(
      'weaponTwice',
    );
    const bows = addWeaponUpgrade(script, 0, { from: 'bow_short', to: 'sword_long' });
    expect(gearOf(bows).steps[0]?.weaponUpgrades).toEqual([
      { from: 'spear_wooden', to: 'spear_iron' },
      { from: 'bow_short', to: 'sword_long' },
    ]);
    const from = { table: 'upgrades', step: 0, row: 1, column: 'from', value: 'spear_wooden' } as const;
    expect(setGearCell(bows.script, from).refused).toBe('weaponTwice');
  });
});
