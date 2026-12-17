import { type CounterId, type Rule, ScriptDocument } from '@open-northland/map-format';
import { describe, expect, it } from 'vitest';
import { createHistory } from '../../../src/history/index.js';
import { scopeOf } from '../../../src/model/index.js';
import {
  addSharedCounter,
  countersInReach,
  deleteCounter,
  setCounterValues,
  shareCounter,
  unshareCounter,
} from '../../../src/rules/script/counters.js';
import { commitScriptEdits } from '../../../src/rules/script/edit.js';
import { setBeforeTravel, travelCounters } from '../../../src/rules/script/travel-counters.js';
import { scriptIndex } from '../../../src/rules/script/used-by.js';
import { SUB_MAP } from '../../fixtures/map.js';
import { openWithScript, rulesScript } from '../../fixtures/rules.js';
import { canonicalScript } from '../../support/canonical-script.js';

/** The fixture's script of one scope with `counters` and with its first rule's actions `actions`. */
function scriptWith(subMap: boolean, over: object, actions: readonly unknown[]): ScriptDocument {
  const base = rulesScript();
  return ScriptDocument.parse({
    ...base,
    ...(subMap ? { header: { ...base.header, subMap: SUB_MAP } } : {}),
    ...over,
    folders: base.folders.map((folder) => ({
      ...folder,
      rules: folder.rules.map((rule) => (rule.id === 'r1' ? { ...rule, actions } : rule)),
    })),
  });
}
const firstRule = (script: ScriptDocument): Rule | undefined =>
  script.folders.flatMap((folder) => folder.rules).find((rule) => rule.id === 'r1');

const adds = (counter: string) => ({ kind: 'addToCounter', counter, amount: 1 });
const copies = (from: string) => ({
  kind: 'setCounter',
  counter: 'ct2',
  value: { kind: 'counter', counter: from },
});

/** A map whose main rules add to its own „Ludzie” (ct1) and copy it to ct2, and whose sub-map has one
 *  counter of its own under the same id. */
function opened() {
  const people = { id: 'ct1', label: 'Ludzie', start: 2, values: [{ value: 0, label: 'nikt' }] };
  const { model } = openWithScript(
    scriptWith(false, { counters: [people, { id: 'ct2', start: 0 }] }, [adds('ct1'), copies('ct1')]),
    scriptWith(true, { counters: [{ id: 'ct1', label: 'Fale', start: 0 }] }, [adds('ct1')]),
  );
  return { model, history: createHistory(), sub: scopeOf(model, SUB_MAP), people };
}

describe('a counter every map shares', () => {
  it('takes its name, start and named values to the main script, and its own map’s lines name it', () => {
    const { model, history, sub, people } = opened();
    const before = [model.main.script, sub.script];
    const move = shareCounter(model, null, 'ct1');
    commitScriptEdits(model, history, null, move);
    expect(model.main.script.sharedCounters).toEqual([{ ...people, id: 'sc1' }]);
    expect(model.main.script.counters).toEqual([{ id: 'ct2', start: 0 }]);
    expect(firstRule(model.main.script)?.actions).toEqual([adds('sc1'), copies('sc1')]);
    expect(sub.script).toBe(before[1]);
    expect(countersInReach(sub.script, model.main.script).map(({ id }) => id)).toEqual(['ct1', 'sc1']);
    expect(canonicalScript(model.main.script)).toStrictEqual(model.main.script);
    history.undo();
    expect([model.main.script, sub.script]).toEqual(before);
  });

  it('is shared from a sub-map, shared no more and deleted as one undo step over every map that names it', () => {
    const { model, history, sub } = opened();
    commitScriptEdits(model, history, SUB_MAP, shareCounter(model, SUB_MAP, 'ct1'));
    expect(history.nextUndo?.subMap).toBe(SUB_MAP);
    expect(sub.script.counters).toBeUndefined();
    const [, ...rest] = firstRule(model.main.script)?.actions ?? [];
    const named = scriptWith(false, { ...model.main.script }, [adds('sc1'), ...rest]);
    model.setDocument(null, 'script', named, ['rules']);

    commitScriptEdits(model, history, SUB_MAP, unshareCounter(model, SUB_MAP, 'sc1'));
    const own = { label: 'Fale', start: 0 };
    expect(model.main.script.sharedCounters).toBeUndefined();
    expect(model.main.script.counters?.at(-1)).toEqual({ id: 'ct3', ...own });
    expect(firstRule(model.main.script)?.actions[0]).toEqual(adds('ct3'));
    expect(sub.script.counters).toEqual([{ id: 'ct1', ...own }]);
    history.undo();
    expect(model.main.script).toBe(named);

    commitScriptEdits(model, history, SUB_MAP, deleteCounter(model, SUB_MAP, 'sc1'));
    expect(model.main.script.sharedCounters).toBeUndefined();
    for (const { script } of [model.main, sub])
      expect(firstRule(script)?.actions[0]).toEqual({ kind: 'addToCounter', counter: null, amount: 1 });
    history.undo();
    expect(model.main.script).toBe(named);
  });

  it('is refused while a counter of another map has its name', () => {
    const { model, sub } = opened();
    const script = { ...sub.script, counters: [{ id: 'ct1' as const, label: 'Ludzie', start: 0 }] };
    model.setDocument(SUB_MAP, 'script', script, ['rules']);
    expect(shareCounter(model, SUB_MAP, 'ct1')).toMatchObject({ edits: [], id: null, refused: 'taken' });
  });

  it('shares nothing once the main script holds as many as it takes', () => {
    const { model } = opened();
    let { script } = model.main;
    for (let id: unknown = ''; id !== null; ) ({ script, id } = addSharedCounter(script, undefined));
    model.setDocument(null, 'script', script, ['rules']);
    expect(shareCounter(model, null, 'ct1')).toMatchObject({ edits: [], id: null, refused: 'listFull' });
  });

  it('names some of its values, and holds no empty list of names', () => {
    const script = opened().model.main.script;
    const id: CounterId = 'ct2';
    const named = setCounterValues(script, id, [{ value: 1, label: 'miecz' }]).script;
    expect(named.counters?.[1]).toEqual({ id, start: 0, values: [{ value: 1, label: 'miecz' }] });
    expect(setCounterValues(named, id, [{ value: 1, label: 'miecz' }]).script).toBe(named);
    expect(setCounterValues(named, id, []).script).toEqual(script);
  });
});

describe('a journey to a map that reads shared counters', () => {
  it('asks for those its rules read and no earlier action writes, and sets one before the journey', () => {
    const { model, history, sub } = opened();
    commitScriptEdits(model, history, SUB_MAP, shareCounter(model, SUB_MAP, 'ct1'));
    const travel = { kind: 'travelToMap', map: SUB_MAP };
    const script = scriptWith(false, { ...model.main.script }, [travel]);
    model.setDocument(null, 'script', script, ['rules']);
    const asked = () => travelCounters(model, model.main.script, 'r1', scriptIndex);
    // The sub-map only adds to it.
    expect(asked()).toEqual([]);
    const shows = { kind: 'setCounter', counter: 'sc1', value: { kind: 'counter', counter: 'sc1' } };
    model.setDocument(SUB_MAP, 'script', scriptWith(true, { ...sub.script }, [shows]), ['rules']);
    expect(asked()).toEqual([{ at: 0, to: SUB_MAP, counters: model.main.script.sharedCounters }]);
    const edit = setBeforeTravel(model.main.script, 'r1', 0, 'sc1');
    commitScriptEdits(model, history, null, { step: edit.step, edits: [edit] });
    expect(firstRule(model.main.script)?.actions).toEqual([
      { kind: 'setCounter', counter: 'sc1', value: null },
      travel,
    ]);
    expect(asked()).toEqual([]);
  });
});
