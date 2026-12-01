import { describe, expect, it } from 'vitest';
import { createHistory } from '../../../src/history/index.js';
import { saveDocuments } from '../../../src/io/index.js';
import { siegeOf } from '../../../src/rules/modules/siege.js';
import { setSiegeNotice } from '../../../src/rules/modules/siege-notices.js';
import { commitScriptAndTextsEdit } from '../../../src/rules/script/edit.js';
import { openedFixture } from '../../fixtures/map.js';
import { openWithScript } from '../../fixtures/rules.js';
import { siegeScript } from '../../fixtures/siege.js';

const SAVED = { release: '0.9.1', at: '2026-11-02T10:00:00Z' };
const strings = () => openedFixture().map.main.strings;

describe('siege notices', () => {
  it("writes a new notice into a new text in the map's language, one undo step with the script", () => {
    const { model, stored } = openWithScript(siegeScript());
    const history = createHistory();
    const edit = setSiegeNotice(
      model.main.script,
      model.main.strings,
      { at: 'landings' },
      'title',
      'pol',
      '  Statki!  ',
    );
    expect(siegeOf(edit.script).landings?.notice).toEqual({ title: 't2' });
    commitScriptAndTextsEdit(model, history, edit);
    expect(model.main.strings.texts.t2).toEqual({ pol: 'Statki!' });
    history.undo();
    expect(saveDocuments(model, model.edited(0), stored, SAVED).writes).toEqual([]);
  });

  it('writes a changed line into the text the notice names, the script as it was', () => {
    const script = siegeScript();
    const edit = setSiegeNotice(script, strings(), { at: 'attacks' }, 'title', 'eng', 'Attack');
    expect(edit.script).toBe(script);
    expect(edit.records.get('t1')?.after).toEqual({ pol: 'Witaj', eng: 'Attack' });
  });

  it('gives a second line a text of its own, and an emptied one leaves the notice its title', () => {
    const where = { at: 'launch', row: 1 } as const;
    const { model } = openWithScript(siegeScript());
    const added = setSiegeNotice(
      model.main.script,
      model.main.strings,
      where,
      'description',
      'pol',
      'Z morza',
    );
    expect(siegeOf(added.script).attacks.launches[1]?.notice).toEqual({ title: 't1', description: 't2' });
    expect(added.step).toEqual({ key: 'rules.addons.siege.steps.launchNotice', params: { n: 2 } });
    commitScriptAndTextsEdit(model, createHistory(), added);
    const emptied = setSiegeNotice(model.main.script, model.main.strings, where, 'description', 'pol', ' ');
    expect(siegeOf(emptied.script).attacks.launches[1]?.notice).toEqual({ title: 't1' });
    expect(emptied.records.size).toBe(0);
  });

  it('takes the notice out with its title, its text left to the Texts stage', () => {
    const edit = setSiegeNotice(siegeScript(), strings(), { at: 'attacks' }, 'title', 'pol', '');
    expect(siegeOf(edit.script).attacks.notice).toBeUndefined();
    expect(edit.records.size).toBe(0);
    expect(() =>
      setSiegeNotice(edit.script, edit.baseStrings, { at: 'attacks' }, 'description', 'pol', 'Bez tytułu'),
    ).toThrow();
  });
});
