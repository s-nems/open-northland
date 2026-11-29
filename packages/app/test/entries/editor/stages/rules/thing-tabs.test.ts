// @vitest-environment jsdom

import { ScriptDocument } from '@open-northland/data/map-format';
import { createHistory } from '@open-northland/editor/history';
import { commitScriptAndPageEdit, commitScriptEdit, scriptIndex } from '@open-northland/editor/rules';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { openWithScript, rulesScript } from '../../../../../../editor/test/fixtures/rules.js';
import { createRuleMarks, guardPicks } from '../../../../../src/entries/editor/stages/rules/map-marks.js';
import { ruleReading } from '../../../../../src/entries/editor/stages/rules/reading.js';
import type { RulesTab } from '../../../../../src/entries/editor/stages/rules/tabs.js';
import { createThingTabs } from '../../../../../src/entries/editor/stages/rules/thing-tabs.js';
import { loadEditorMessages } from '../../../../../src/i18n/editor/index.js';
import { nodeBounds } from '../../../../../src/view/picking.js';
import { stubClothing } from '../../../../support/clothing.js';
import { fakeMap, STORED_NAMES, stubRulesLayout } from '../../../../support/rules-stage.js';

/** The tabs of things over the fixture, its area `a1` on the 6 x 4 nodes of the fixture map. */
async function thingTabs() {
  const words = await loadEditorMessages('pol');
  const base = rulesScript();
  const places = base.places.map((place) =>
    place.id === 'a1' ? { ...place, hx: 2, hy: 1, range: 1 } : place,
  );
  const { model } = openWithScript(ScriptDocument.parse({ ...base, places }));
  const history = createHistory();
  const index = scriptIndex(model.main);
  const reading = ruleReading(model, model.main, index, STORED_NAMES, words);
  let tab: RulesTab = 'rules';
  const raw = fakeMap();
  const map = guardPicks(
    raw,
    () => model.main.script,
    () => [tab],
  );
  const marks = createRuleMarks({
    map,
    index,
    names: reading.names,
    script: () => model.main.script,
    words: words.rules,
    where: (place) => place.id,
    nodes: nodeBounds(model.main.terrain),
  });
  const things = createThingTabs({
    words,
    model,
    scope: model.main,
    reading,
    index,
    goods: [],
    clothing: stubClothing(),
    frame: () => document.body,
    commit: (edit) => commitScriptEdit(model, history, edit),
    commitText: () => {},
    commitPage: (edit, made) => commitScriptAndPageEdit(model, history, edit, made),
    toast: () => {},
    scale: () => 1,
    map,
    marks,
    tab: () => tab,
    reveal(next) {
      tab = next;
      marks.showTab(things.marks(next));
      for (const [own, each] of things.all) each.show(own === next);
    },
    openLine: () => {},
    openPlan: () => {},
    showUsers: () => {},
    folder: () => undefined,
    folderName: () => '',
  });
  for (const [, each] of things.all) document.body.append(each.list, each.detail);
  return { things, raw, tab: () => tab };
}

beforeEach(stubRulesLayout);
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  document.body.replaceChildren();
});

describe('the tabs of things', () => {
  it('opens a place or a group in its tab, the map showing it and fitting an area whole', async () => {
    const { things, raw, tab } = await thingTabs();
    expect(things.openThing('a1')).toBe(true);
    expect(tab()).toBe('places');
    expect(raw.marks()?.places).toEqual([
      { kind: 'area', hx: 2, hy: 1, size: 1, label: 'Wioska', lit: true },
    ]);
    expect(raw.fitted().at(-1)).toEqual({ x0: 1, x1: 3, y0: 0, y1: 2 });
    expect(things.openThing('g1')).toBe(true);
    expect([tab(), things.marks('groups')]).toEqual([
      'groups',
      { kind: 'group', group: things.groups.chosen() },
    ]);
    expect(raw.revealed().at(-1)).toEqual([2, 2]);
    expect(things.openThing('r1')).toBe(false);
    expect(things.marks('signals')).toEqual({ kind: 'none' });
  });
});
