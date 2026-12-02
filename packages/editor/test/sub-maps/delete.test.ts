import {
  isRefusalReason,
  MetaDocument,
  validateMap,
  writeMapDocument,
} from '@open-northland/data/map-format';
import { describe, expect, it } from 'vitest';
import { gameStageFindings } from '../../src/check/validation.js';
import { createHistory } from '../../src/history/index.js';
import { decodedTerrainOf, type EditorDocument, openMapModel, scopeOf } from '../../src/model/index.js';
import { addSubMap, deleteSubMap, subMapRemoval } from '../../src/sub-maps/index.js';
import { CONTENT_NAMES, SUB_MAP, storedFiles } from '../fixtures/map.js';
import { GROUND, mapWithRules, RULES, startRule } from '../support/sub-map-rules.js';

const ADDED = 's2';

/** The fixture with a second sub-map, the main map and it each holding a rule that starts `s1`. */
function startedTwice() {
  const opened = mapWithRules(new Map([[null, [startRule('r7', SUB_MAP)]]]));
  const { model, history } = opened;
  addSubMap(model, history, { size: { width: 60, height: 60 }, ground: GROUND, title: 'Wieża' }, RULES);
  const { script } = scopeOf(model, ADDED);
  const [first] = script.folders;
  if (first === undefined) throw new Error('a new script holds a folder');
  model.setDocument(
    ADDED,
    'script',
    { ...script, folders: [{ ...first, rules: [startRule('r1', SUB_MAP)] }] },
    ['rules'],
  );
  return opened;
}

const startsOf = (rules: readonly { readonly actions: readonly unknown[] }[]) =>
  rules.flatMap((rule) => rule.actions);

describe('deleting a sub-map', () => {
  it('names what goes with it and the rules elsewhere that start it', () => {
    const { model } = startedTwice();
    expect(subMapRemoval(model, SUB_MAP)).toEqual({
      size: { width: 3, height: 2 },
      rules: 0,
      pages: 1,
      texts: 1,
      emptied: [
        { subMap: null, rule: 'r7' },
        { subMap: ADDED, rule: 'r1' },
      ],
    });
    expect(() => subMapRemoval(model, 's9')).toThrow('s9');
  });

  it('takes the sub-map off and empties every start of it as one step, which undoes whole', () => {
    const { model, history } = startedTwice();
    const held = model.subMaps.get(SUB_MAP);
    deleteSubMap(model, history, SUB_MAP);

    expect([...model.subMaps.keys()]).toEqual([ADDED]);
    expect(model.meta.subMaps.map(({ id }) => id)).toEqual([ADDED]);
    const actions = (subMap: typeof ADDED | null) =>
      startsOf(scopeOf(model, subMap).script.folders.flatMap((folder) => folder.rules));
    expect(actions(null).at(-1)).toEqual({ kind: 'travelToMap', map: null });
    expect(actions(ADDED)).toEqual([{ kind: 'travelToMap', map: null }]);
    expect(history.nextUndo?.name).toEqual({
      key: 'rules.steps.deleteSubMap',
      params: { title: 'Jaskinia' },
    });

    history.undo();
    expect(model.subMaps.get(SUB_MAP)).toBe(held);
    expect(actions(null).at(-1)).toEqual({ kind: 'travelToMap', map: SUB_MAP });
    expect(actions(ADDED)).toEqual([{ kind: 'travelToMap', map: SUB_MAP }]);
    history.redo();
    expect(model.subMaps.has(SUB_MAP)).toBe(false);
  });

  it('takes its intended marks with it, so a sub-map added under its id starts without them', () => {
    const { model, history } = startedTwice();
    const target = { kind: 'id', id: 'p1' } as const;
    const marks: EditorDocument['intended'] = [
      { check: 'rules.unusedPlace', subMap: ADDED, target },
      { check: 'rules.unusedPlace', target },
    ];
    model.setEditor({ ...model.editor, intended: marks }, ['rules']);
    deleteSubMap(model, history, ADDED);
    expect(model.editor.intended).toEqual([marks[1]]);
    history.undo();
    expect(model.editor.intended).toEqual(marks);
    history.redo();
    const size = { width: 60, height: 60 };
    const again = addSubMap(model, history, { size, ground: GROUND, title: 'Grota' }, RULES);
    expect([again, model.editor.intended]).toEqual([{ subMap: ADDED }, [marks[1]]]);
  });

  it('takes every entry of a sub-map a hostile meta document lists twice, so the game plays the map', () => {
    const stored = storedFiles();
    const meta = MetaDocument.parse(JSON.parse(stored.documents.meta ?? ''));
    const twice = { ...meta, subMaps: [...meta.subMaps, ...meta.subMaps] };
    const documents = { ...stored.documents, meta: writeMapDocument(MetaDocument, twice) };
    const read = validateMap({ ...stored, documents }, CONTENT_NAMES);
    if (read.map === null) throw new Error('a map past its shape stage opens');
    const model = openMapModel(read.map);
    const refused = () =>
      gameStageFindings(model, CONTENT_NAMES, (scope) => decodedTerrainOf(scope.terrain))
        .findings.map(({ check }) => check)
        .filter(isRefusalReason);
    expect(refused()).toEqual(['identity.repeatedId']);
    deleteSubMap(model, createHistory(), SUB_MAP);
    expect([model.meta.subMaps, model.subMaps.size, refused()]).toEqual([[], 0, []]);
  });
});
