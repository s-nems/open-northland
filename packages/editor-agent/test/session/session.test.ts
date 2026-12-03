import type { SubMapId } from '@open-northland/data';
import { createHistory } from '@open-northland/editor/history';
import { type MapModel, type ScopeDocuments, scopeOf } from '@open-northland/editor/model';
import { addFolder, setFolderLabel } from '@open-northland/editor/rules';
import type { Place, ScriptDocument } from '@open-northland/map-format';
import { describe, expect, it } from 'vitest';
import { createAgentSession } from '../../src/session/session.js';
import { agentModel } from '../support/agent-map.js';

const editScript = (
  model: MapModel,
  scope: SubMapId | null,
  edit: (script: ScriptDocument) => ScriptDocument,
) => model.setDocument(scope, 'script', edit(scopeOf(model, scope).script), ['rules']);

const relabelRule = (id: string, label: string) => (script: ScriptDocument) => ({
  ...script,
  folders: script.folders.map((folder) => ({
    ...folder,
    rules: folder.rules.map((rule) => (rule.id === id ? { ...rule, label } : rule)),
  })),
});

const point = (n: number): Place => ({ id: `p${n}` as const, kind: 'point', hx: n, hy: n });
const addPlaces =
  (...places: Place[]) =>
  (script: ScriptDocument) => ({ ...script, places: [...script.places, ...places] });

/** The scope's documents as they are now, which an edit then replaces. */
const documentsOf = (model: MapModel, scope: SubMapId | null): ScopeDocuments => {
  const { script, texts, briefing } = scopeOf(model, scope);
  return { script, texts, briefing };
};

describe('the agent session', () => {
  it("reports the player's changed, new and deleted rules and things since the last call", () => {
    const model = agentModel(undefined, { subMaps: false });
    const session = createAgentSession();
    session.begin(model, null);
    editScript(model, null, relabelRule('r2', 'Czekaj'));
    editScript(model, null, addPlaces(point(9)));
    model.setDocument(null, 'texts', { ...model.main.texts, texts: {} }, ['texts']);

    expect(session.begin(model, null).playerEdits).toEqual([
      { id: 'r2', kind: 'changed' },
      { id: 'p9', kind: 'added' },
      { id: 't1', kind: 'deleted' },
    ]);
    expect(session.begin(model, null).playerEdits).toEqual([]);
  });

  it("leaves out the layer's own write but keeps a player edit made during the call", () => {
    const model = agentModel(undefined, { subMaps: false });
    const session = createAgentSession();
    session.begin(model, null);
    editScript(model, null, relabelRule('r3', 'Gracz'));
    const before = documentsOf(model, null);
    editScript(model, null, relabelRule('r1', 'Agent'));
    session.wrote(model, null, before);

    expect(session.begin(model, null).playerEdits).toEqual([{ id: 'r3', kind: 'changed' }]);
    expect(session.begin(model, null).playerEdits).toEqual([]);
  });

  it("reports a player's new, renamed, moved and deleted folder, but not a rule edit inside one", () => {
    const model = agentModel(undefined, { subMaps: false });
    const session = createAgentSession();
    session.begin(model, null);
    editScript(model, null, relabelRule('r1', 'Gracz'));
    expect(session.begin(model, null).playerEdits).toEqual([{ id: 'r1', kind: 'changed' }]);

    editScript(model, null, (script) => addFolder(script, 0).script);
    editScript(model, null, (script) => setFolderLabel(script, 'f2', 'Finał').script);
    expect(session.begin(model, null).playerEdits).toEqual([
      { id: 'f3', kind: 'added' },
      { id: 'f2', kind: 'changed' },
    ]);

    editScript(model, null, (script) => ({ ...script, folders: [...script.folders].reverse() }));
    expect(
      session
        .begin(model, null)
        .playerEdits.map((edit) => edit.id)
        .sort(),
    ).toEqual(['f1', 'f2', 'f3']);

    editScript(model, null, (script) => ({
      ...script,
      folders: script.folders.filter((f) => f.id !== 'f3'),
    }));
    expect(session.begin(model, null).playerEdits).toEqual([{ id: 'f3', kind: 'deleted' }]);
  });

  it("takes the layer's own new folder as seen, and reports the player moving it later", () => {
    const model = agentModel(undefined, { subMaps: false });
    const session = createAgentSession();
    session.begin(model, null);
    const before = documentsOf(model, null);
    editScript(model, null, (script) => addFolder(script, script.folders.length).script);
    session.wrote(model, null, before);
    expect(session.begin(model, null).playerEdits).toEqual([]);

    editScript(model, null, (script) => ({ ...script, folders: [...script.folders].reverse() }));
    expect(
      session
        .begin(model, null)
        .playerEdits.map((edit) => edit.id)
        .sort(),
    ).toEqual(['f1', 'f2', 'f3']);
  });

  it('keeps each scope apart', () => {
    const model = agentModel();
    const session = createAgentSession();
    session.begin(model, null);
    session.begin(model, 's1');
    editScript(model, 's1', addPlaces(point(4)));

    expect(session.begin(model, null).playerEdits).toEqual([]);
    expect(session.begin(model, 's1').playerEdits).toEqual([{ id: 'p4', kind: 'added' }]);
  });

  it('reports nothing on the first call on a scope', () => {
    const model = agentModel();
    const session = createAgentSession();
    session.begin(model, null);
    editScript(model, 's1', addPlaces(point(4)));
    expect(session.begin(model, 's1').playerEdits).toEqual([]);
  });

  it('reports another open map once, without its differences as edits, and forgets what tools kept', () => {
    const session = createAgentSession();
    const memory = { make: () => new Map<string, number>() };
    session.begin(agentModel(), null);
    session.kept(memory).set('q1', 1);
    const other = agentModel();
    editScript(other, null, relabelRule('r2', 'Inna'));

    expect(session.begin(other, null)).toMatchObject({ mapChanged: true, playerEdits: [] });
    expect(session.begin(other, null).mapChanged).toBe(false);
    expect(session.kept(memory).size).toBe(0);
  });

  it('moves rev by one per change an answer sees, however many documents it replaced, and never back', () => {
    const model = agentModel(undefined, { subMaps: false });
    const history = createHistory();
    const session = createAgentSession();
    const first = session.begin(model, null).rev;
    expect(session.begin(model, null).rev).toBe(first);

    editScript(model, null, relabelRule('r2', 'Czekaj'));
    editScript(model, null, addPlaces(point(9)));
    model.setDocument(null, 'texts', { ...model.main.texts, texts: {} }, ['texts']);
    expect(session.rev(model)).toBe(first + 1);
    expect(session.begin(model, null).rev).toBe(first + 1);

    const base = model.main.script;
    const next = relabelRule('r1', 'Agent')(base);
    model.setDocument(null, 'script', next, ['rules']);
    history.record({
      stage: 'rules',
      subMap: null,
      name: { key: 'test', params: {} },
      bytes: 0,
      apply: () => model.setDocument(null, 'script', next, ['rules']),
      revert: () => model.setDocument(null, 'script', base, ['rules']),
    });
    expect(session.rev(model)).toBe(first + 2);
    history.undo();
    expect(session.begin(model, null).rev).toBe(first + 3);
  });
});
