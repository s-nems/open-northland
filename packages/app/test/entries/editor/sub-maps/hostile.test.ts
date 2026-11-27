import {
  isRefusalReason,
  MetaDocument,
  type Rule,
  ScriptDocument,
  type SubMapId,
  validateMap,
  writeMapDocument,
} from '@open-northland/data/map-format';
import { type Finding, gameStageFindings, scopeToShow } from '@open-northland/editor/check';
import { createHistory } from '@open-northland/editor/history';
import { decodedTerrainOf, type MapModel, openMapModel, scopeOf } from '@open-northland/editor/model';
import { deleteSubMap, renameSubMap, startLoop, subMapTitleRefusal } from '@open-northland/editor/sub-maps';
import { describe, expect, it } from 'vitest';
import {
  CONTENT_NAMES,
  openedFixture,
  SUB_MAP,
  storedFiles,
  subMapDocuments,
} from '../../../../../editor/test/fixtures/map.js';
import { subMapName } from '../../../../src/entries/editor/sub-maps/name.js';
import { loadEditorMessages } from '../../../../src/i18n/editor/index.js';

const SECOND: SubMapId = 's2';
const STEP = { name: { key: 'rules.steps.addSubMap', params: {} }, stage: 'rules' } as const;

/** A rule `id` that starts sub-map `to` at once. */
const start = (id: Rule['id'], to: SubMapId): Rule => ({
  id,
  active: true,
  visible: false,
  require: 'all',
  conditions: [{ op: 'True' }],
  actions: [{ op: 'StartSubMission', map: to }],
});

/** The fixture with a second sub-map of the same documents titled `title`, and `rules` in the scopes
 *  they name. */
function mapOf(rules: ReadonlyMap<SubMapId | null, readonly Rule[]>, title = 'Wieża'): MapModel {
  const model = openMapModel(openedFixture().map);
  const { meta } = model;
  model.addSubMap(
    { ...meta, subMaps: [...meta.subMaps, { id: SECOND, title: { pol: title } }] },
    subMapDocuments(SECOND),
    STEP,
  );
  for (const [subMap, held] of rules) {
    const { script } = scopeOf(model, subMap);
    const [first, ...rest] = script.folders;
    if (first === undefined) throw new Error('a script holds a folder');
    const next = ScriptDocument.parse({
      ...script,
      folders: [{ ...first, rules: [...first.rules, ...held] }, ...rest],
    });
    model.setDocument(subMap, 'script', next, ['rules']);
  }
  return model;
}

/** What the game refuses `model` for, as Sprawdzenie lists it. */
const refusalsOf = (model: MapModel): readonly Finding[] =>
  gameStageFindings(model, CONTENT_NAMES, (scope) => decodedTerrainOf(scope.terrain)).findings.filter(
    ({ check }) => isRefusalReason(check),
  );
const reasons = (model: MapModel) => refusalsOf(model).map(({ check, subject }) => [check, subject.subMap]);

describe('a map whose sub-maps start each other in a loop', () => {
  it('opens, says why the game refuses it and leads to the rule; a delete breaks the loop to a field to fill', () => {
    const model = mapOf(
      new Map([
        [SUB_MAP, [start('r1', SECOND)]],
        [SECOND, [start('r1', SUB_MAP)]],
      ]),
    );
    expect(reasons(model)).toContainEqual(['references.subMapCycle', SUB_MAP]);
    // Its row leads from the main map's view to the rule in the sub-map that closes the loop.
    const loop = refusalsOf(model).find(({ check }) => check === 'references.subMapCycle');
    expect(loop?.fix?.to).toMatchObject({ kind: 'rule', rule: 'r1' });
    expect(loop === undefined ? null : scopeToShow(loop.subject, loop.fix, null)).toBe(SUB_MAP);
    // The editor offers no start that closes a loop.
    expect(startLoop(model, SUB_MAP, SECOND)).toBe('loop');

    deleteSubMap(model, createHistory(), SECOND);
    expect(reasons(model)).toEqual([['references.emptyField', SUB_MAP]]);
  });
});

describe('a rule naming a sub-map the map does not list', () => {
  it('opens, says the map names what it lacks and leads to the rule', () => {
    const model = mapOf(new Map([[null, [start('r9', 's9')]]]));
    expect(reasons(model)).toContainEqual(['references.dangling', null]);
    const lost = refusalsOf(model).find(({ check }) => check === 'references.dangling');
    expect(lost?.fix?.to).toMatchObject({ kind: 'rule', rule: 'r9' });
  });
});

describe('a map that lists one sub-map twice', () => {
  it('opens, says the game reads it as damaged, and a delete takes every entry so the game plays it', () => {
    const stored = storedFiles();
    const meta = MetaDocument.parse(JSON.parse(stored.documents.meta ?? ''));
    const twice = { ...meta, subMaps: [...meta.subMaps, ...meta.subMaps] };
    const read = validateMap(
      { ...stored, documents: { ...stored.documents, meta: writeMapDocument(MetaDocument, twice) } },
      CONTENT_NAMES,
    );
    if (read.map === null) throw new Error('a map past its shape stage opens');
    const model = openMapModel(read.map);
    expect(reasons(model)).toContainEqual(['identity.repeatedId', null]);

    deleteSubMap(model, createHistory(), SUB_MAP);
    expect([model.meta.subMaps, model.subMaps.size]).toEqual([[], 0]);
    expect(reasons(model)).toEqual([]);
  });
});

describe('a map whose two sub-maps carry one name', () => {
  it('opens, tells them apart by their place, refuses that name to either, and lets either take another', async () => {
    const model = mapOf(new Map(), 'Jaskinia');
    const apart = (await loadEditorMessages('pol')).rules.slots.subMapApart;
    const names = () => [SUB_MAP, SECOND].map((id) => subMapName(model.meta, id, 'pol', apart));
    expect(names()).toEqual(['Jaskinia (mapa podrzędna 1)', 'Jaskinia (mapa podrzędna 2)']);
    expect(reasons(model)).toEqual([]);
    expect(subMapTitleRefusal(model.meta, 'Jaskinia', SUB_MAP)).toEqual({ refused: 'taken', place: 2 });
    expect(renameSubMap(model, createHistory(), SECOND, 'Grota')).toBeNull();
    expect(names()).toEqual(['Jaskinia', 'Grota']);
  });
});
