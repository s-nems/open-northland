import type { SubMapId } from '@open-northland/data';
import { createHistory, type History } from '@open-northland/editor/history';
import { type MapModel, scopeOf } from '@open-northland/editor/model';
import { seatPlan, setStance, setTaskField } from '@open-northland/editor/players';
import { addFolder, setFolderLabel } from '@open-northland/editor/rules';
import type { Place, ScriptDocument } from '@open-northland/map-format';
import { describe, expect, it } from 'vitest';
import { PEOPLE } from '../../../editor/test/fixtures/people.js';
import { createAgentSession, type OpenMap, type SeenDocuments } from '../../src/session/session.js';
import { agentModel } from '../support/agent-map.js';

/** Seat 1 of the fixture plays the vikings. */
const SEAT_ONE_PEOPLE = { people: PEOPLE, seatTribe: 'viking' };

const histories = new WeakMap<MapModel, History>();
/** `model` open with a history of its own, the same one each time. */
function at(model: MapModel): OpenMap {
  const history = histories.get(model) ?? createHistory();
  histories.set(model, history);
  return { model, history };
}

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

const withPlanTask = (script: ScriptDocument, plan: ScriptDocument['computer'][number]): ScriptDocument => ({
  ...script,
  computer: script.computer.map((row) => (row.seat === plan.seat ? plan : row)),
});

const point = (n: number): Place => ({ id: `p${n}` as const, kind: 'point', hx: n, hy: n });
const addPlaces =
  (...places: Place[]) =>
  (script: ScriptDocument) => ({ ...script, places: [...script.places, ...places] });

/** Relabels rule `id` as one undo step of `history`. */
function recordRelabel(model: MapModel, history: History, id: string, label: string): void {
  const base = model.main.script;
  const next = relabelRule(id, label)(base);
  model.setDocument(null, 'script', next, ['rules']);
  history.record({
    stage: 'rules',
    subMap: null,
    name: { key: 'test', params: {} },
    bytes: 0,
    apply: () => model.setDocument(null, 'script', next, ['rules']),
    revert: () => model.setDocument(null, 'script', base, ['rules']),
  });
}

/** The scope's documents as they are now, which an edit then replaces. */
const documentsOf = (model: MapModel, scope: SubMapId | null): SeenDocuments => {
  const { script, texts, briefing } = scopeOf(model, scope);
  return { script, texts, briefing, editor: model.editor, meta: model.meta };
};

describe('the agent session', () => {
  it("reports the player's changed, new and deleted rules and things since the last call", () => {
    const model = agentModel(undefined, { subMaps: false });
    const session = createAgentSession();
    session.begin(at(model), null);
    editScript(model, null, relabelRule('r2', 'Czekaj'));
    editScript(model, null, addPlaces(point(9)));
    model.setDocument(null, 'texts', { ...model.main.texts, texts: {} }, ['texts']);

    expect(session.begin(at(model), null).playerEdits).toEqual([
      { id: 'r2', kind: 'changed' },
      { id: 'p9', kind: 'added' },
      { id: 't1', kind: 'deleted' },
    ]);
    expect(session.begin(at(model), null).playerEdits).toEqual([]);
  });

  it("reports the player's counter edits", () => {
    const model = agentModel(undefined, { subMaps: false });
    const session = createAgentSession();
    session.begin(at(model), null);
    editScript(model, null, (script) => ({
      ...script,
      counters: [...(script.counters ?? []), { id: 'ct9', start: 3 }],
    }));

    expect(session.begin(at(model), null).playerEdits).toEqual([{ id: 'ct9', kind: 'added' }]);
  });

  it("reports the player's edits of a seat's plan, a stance and the ending", () => {
    const model = agentModel(undefined, { subMaps: false });
    const session = createAgentSession();
    session.begin(at(model), null);
    editScript(model, null, (script) => {
      const plan = seatPlan(script, 1);
      return setStance(
        withPlanTask(script, setTaskField(plan, 0, 'weight', 5, SEAT_ONE_PEOPLE)),
        0,
        1,
        'enemy',
        false,
      );
    });
    model.setEditor({ ...model.editor, ending: { choice: 'eliminate' } }, ['rules']);

    expect(session.begin(at(model), null).playerEdits).toEqual([
      { id: 'seat 1 plan', kind: 'changed' },
      { id: 'stance 0->1', kind: 'added' },
      { id: 'ending', kind: 'changed' },
    ]);
  });

  it("reports the player's change of who plays a seat in the lobby as the seat's control", () => {
    const model = agentModel(undefined, { subMaps: false });
    const session = createAgentSession();
    session.begin(at(model), null);
    editScript(model, null, (script) => ({
      ...script,
      lobby: { offers: [{ seat: 0, allowed: ['human', 'computer', 'none'] }] },
    }));

    expect(session.begin(at(model), null).playerEdits).toEqual([{ id: 'seat 0 control', kind: 'changed' }]);
  });

  it("reports the player's moved and new units", () => {
    const model = agentModel(undefined, { subMaps: false });
    const session = createAgentSession();
    session.begin(at(model), null);
    const [first, ...rest] = model.main.script.units;
    if (first === undefined) throw new Error('the rules fixture places units');
    const placed = { ...first, id: 'u99' as const, hx: first.hx + 1 };
    editScript(model, null, (script) => ({
      ...script,
      units: [...rest, { ...first, hx: first.hx + 2 }, placed],
    }));

    expect(session.begin(at(model), null).playerEdits).toEqual([
      { id: first.id, kind: 'changed' },
      { id: 'u99', kind: 'added' },
    ]);
  });

  it("reports the player's edit of a briefing page", () => {
    const model = agentModel(undefined, { subMaps: false });
    const session = createAgentSession();
    session.begin(at(model), null);
    const { briefing } = model.main;
    const pages = briefing.pages.map((page) => ({ ...page, label: 'Wstęp' }));
    model.setDocument(null, 'briefing', { ...briefing, pages }, ['texts']);

    expect(session.begin(at(model), null).playerEdits).toEqual([{ id: 'pg1', kind: 'changed' }]);
  });

  it("leaves out the layer's own write but keeps a player edit made during the call", () => {
    const model = agentModel(undefined, { subMaps: false });
    const session = createAgentSession();
    session.begin(at(model), null);
    editScript(model, null, relabelRule('r3', 'Gracz'));
    const before = documentsOf(model, null);
    editScript(model, null, relabelRule('r1', 'Agent'));
    session.wrote(at(model), null, before, null);

    expect(session.begin(at(model), null).playerEdits).toEqual([{ id: 'r3', kind: 'changed' }]);
    expect(session.begin(at(model), null).playerEdits).toEqual([]);
  });

  it("reports a player's new, renamed, moved and deleted folder, but not a rule edit inside one", () => {
    const model = agentModel(undefined, { subMaps: false });
    const session = createAgentSession();
    session.begin(at(model), null);
    editScript(model, null, relabelRule('r1', 'Gracz'));
    expect(session.begin(at(model), null).playerEdits).toEqual([{ id: 'r1', kind: 'changed' }]);

    editScript(model, null, (script) => addFolder(script, 0).script);
    editScript(model, null, (script) => setFolderLabel(script, 'f2', 'Finał').script);
    expect(session.begin(at(model), null).playerEdits).toEqual([
      { id: 'f3', kind: 'added' },
      { id: 'f2', kind: 'changed' },
    ]);

    editScript(model, null, (script) => ({ ...script, folders: [...script.folders].reverse() }));
    expect(
      session
        .begin(at(model), null)
        .playerEdits.map((edit) => edit.id)
        .sort(),
    ).toEqual(['f1', 'f2', 'f3']);

    editScript(model, null, (script) => ({
      ...script,
      folders: script.folders.filter((f) => f.id !== 'f3'),
    }));
    expect(session.begin(at(model), null).playerEdits).toEqual([{ id: 'f3', kind: 'deleted' }]);
  });

  it("takes the layer's own new folder as seen, and reports the player moving it later", () => {
    const model = agentModel(undefined, { subMaps: false });
    const session = createAgentSession();
    session.begin(at(model), null);
    const before = documentsOf(model, null);
    editScript(model, null, (script) => addFolder(script, script.folders.length).script);
    session.wrote(at(model), null, before, null);
    expect(session.begin(at(model), null).playerEdits).toEqual([]);

    editScript(model, null, (script) => ({ ...script, folders: [...script.folders].reverse() }));
    expect(
      session
        .begin(at(model), null)
        .playerEdits.map((edit) => edit.id)
        .sort(),
    ).toEqual(['f1', 'f2', 'f3']);
  });

  it('keeps each scope apart', () => {
    const model = agentModel();
    const session = createAgentSession();
    session.begin(at(model), null);
    session.begin(at(model), 's1');
    editScript(model, 's1', addPlaces(point(4)));

    expect(session.begin(at(model), null).playerEdits).toEqual([]);
    expect(session.begin(at(model), 's1').playerEdits).toEqual([{ id: 'p4', kind: 'added' }]);
  });

  it('reports nothing on the first call on a scope', () => {
    const model = agentModel();
    const session = createAgentSession();
    session.begin(at(model), null);
    editScript(model, 's1', addPlaces(point(4)));
    expect(session.begin(at(model), 's1').playerEdits).toEqual([]);
  });

  it('reports another open map once, without its differences as edits, and forgets what tools kept', () => {
    const session = createAgentSession();
    const memory = { make: () => new Map<string, number>() };
    session.begin(at(agentModel()), null);
    session.kept(memory).set('q1', 1);
    const other = agentModel();
    editScript(other, null, relabelRule('r2', 'Inna'));

    expect(session.begin(at(other), null)).toMatchObject({ mapChanged: true, playerEdits: [] });
    expect(session.begin(at(other), null).mapChanged).toBe(false);
    expect(session.kept(memory).size).toBe(0);
  });

  it('moves rev by one per change an answer sees, however many documents it replaced, and never back', () => {
    const model = agentModel(undefined, { subMaps: false });
    const { history } = at(model);
    const session = createAgentSession();
    const first = session.begin(at(model), null).rev;
    expect(session.begin(at(model), null).rev).toBe(first);

    editScript(model, null, relabelRule('r2', 'Czekaj'));
    editScript(model, null, addPlaces(point(9)));
    model.setDocument(null, 'texts', { ...model.main.texts, texts: {} }, ['texts']);
    expect(session.rev(at(model))).toBe(first + 1);
    expect(session.begin(at(model), null).rev).toBe(first + 1);

    recordRelabel(model, history, 'r1', 'Agent');
    expect(session.rev(at(model))).toBe(first + 2);
    history.undo();
    expect(session.begin(at(model), null).rev).toBe(first + 3);
  });

  it('keeps rev and reports nothing when the map is as the last answer saw it, after an undo and its redo', () => {
    const model = agentModel(undefined, { subMaps: false });
    const { history } = at(model);
    const session = createAgentSession();
    recordRelabel(model, history, 'r1', 'Gracz');
    const start = session.begin(at(model), null);

    history.undo();
    history.redo();
    expect(session.begin(at(model), null)).toMatchObject({ rev: start.rev, playerEdits: [], undone: [] });

    recordRelabel(model, history, 'r2', 'Inny');
    history.undo();
    expect(session.begin(at(model), null)).toMatchObject({ rev: start.rev, playerEdits: [] });

    history.undo();
    expect(session.begin(at(model), null)).toMatchObject({
      rev: start.rev + 1,
      playerEdits: [{ id: 'r1', kind: 'changed' }],
    });
  });

  it("names the layer's steps the player undid, newest first, once, and not their changes as player edits", () => {
    const model = agentModel(undefined, { subMaps: false });
    const { history } = at(model);
    const session = createAgentSession();
    session.begin(at(model), null);
    const write = (id: string, note: string) => {
      const before = documentsOf(model, null);
      const states = { before: history.state, after: {} };
      recordRelabel(model, history, id, note);
      session.wrote(at(model), null, before, { states: { ...states, after: history.state }, note });
    };
    write('r1', 'First');
    write('r2', 'Second');
    write('r3', 'Third');
    history.undo();
    history.undo();

    editScript(model, null, relabelRule('r1', 'Gracz'));

    expect(session.begin(at(model), null)).toMatchObject({
      undone: ['Third', 'Second'],
      playerEdits: [{ id: 'r1', kind: 'changed' }],
    });
    expect(session.begin(at(model), null).undone).toEqual([]);
  });
});
