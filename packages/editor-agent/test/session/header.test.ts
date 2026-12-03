import type { SubMapId } from '@open-northland/data';
import { type MapModel, type ScopeDocuments, scopeOf } from '@open-northland/editor/model';
import type { Place, ScriptDocument } from '@open-northland/map-format';
import { describe, expect, it } from 'vitest';
import { createAgentSession, headerLine, MAX_NAMED_EDITS } from '../../src/session/header.js';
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

/** The header of the next call on `scope`. */
const nextHeader = (
  session: ReturnType<typeof createAgentSession>,
  model: MapModel,
  scope: SubMapId | null,
) => headerLine(model, scope, session.begin(model, scope));

describe('the response header', () => {
  it('names the map, the scope and the model generation', () => {
    const model = agentModel();
    expect(nextHeader(createAgentSession(), model, 's1')).toBe(
      `map "Dolina" | scope s1 | rev ${model.generation}`,
    );
  });

  it("reports the player's changed, new and deleted rules and things since the last call", () => {
    const model = agentModel(undefined, { subMaps: false });
    const session = createAgentSession();
    session.begin(model, null);
    editScript(model, null, relabelRule('r2', 'Czekaj'));
    editScript(model, null, addPlaces(point(9)));
    model.setDocument(null, 'texts', { ...model.main.texts, texts: {} }, ['texts']);

    expect(nextHeader(session, model, null)).toBe(
      `map "Dolina" | scope main | rev ${model.generation} | 3 player edits since your last call: r2, p9 (new), t1 (deleted)`,
    );
    expect(nextHeader(session, model, null)).not.toContain('player edit');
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

  it('keeps each scope apart and qualifies ids on a map with sub-maps', () => {
    const model = agentModel();
    const session = createAgentSession();
    session.begin(model, null);
    session.begin(model, 's1');
    editScript(model, 's1', addPlaces(point(4)));

    expect(session.begin(model, null).playerEdits).toEqual([]);
    expect(nextHeader(session, model, 's1')).toContain('| 1 player edit since your last call: s1:p4 (new)');
  });

  it('reports nothing on the first call on a scope', () => {
    const model = agentModel();
    const session = createAgentSession();
    session.begin(model, null);
    editScript(model, 's1', addPlaces(point(4)));
    expect(session.begin(model, 's1').playerEdits).toEqual([]);
  });

  it('names the first edits and counts the rest', () => {
    const model = agentModel(undefined, { subMaps: false });
    const session = createAgentSession();
    session.begin(model, null);
    const extra = 5;
    const added = Array.from({ length: MAX_NAMED_EDITS + extra }, (_, n) => point(100 + n));
    editScript(model, null, addPlaces(...added));
    expect(nextHeader(session, model, null)).toMatch(
      new RegExp(
        `${added.length} player edits since your last call: p100 \\(new\\), .*p119 \\(new\\) and ${extra} more$`,
      ),
    );
  });

  it('reports another open map once, without its differences as edits', () => {
    const session = createAgentSession();
    session.begin(agentModel(), null);
    const other = agentModel();
    editScript(other, null, relabelRule('r2', 'Inna'));

    const changed = session.begin(other, null);
    expect(changed).toEqual({ mapChanged: true, playerEdits: [] });
    expect(headerLine(other, null, changed)).toContain(' | map_changed: ');
    expect(session.begin(other, null).mapChanged).toBe(false);
  });
});
