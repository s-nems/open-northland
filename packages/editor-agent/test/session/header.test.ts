import type { SubMapId } from '@open-northland/data';
import { createHistory, type History } from '@open-northland/editor/history';
import { type MapModel, scopeOf } from '@open-northland/editor/model';
import { type Place, type ScriptDocument, TextsDocument } from '@open-northland/map-format';
import { describe, expect, it } from 'vitest';
import { briefHeader, headerLine, MAX_NAMED_EDITS } from '../../src/session/header.js';
import { createAgentSession, type OpenMap } from '../../src/session/session.js';
import { agentModel } from '../support/agent-map.js';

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

const point = (n: number): Place => ({ id: `p${n}` as const, kind: 'point', hx: n, hy: n });
const addPlaces =
  (...places: Place[]) =>
  (script: ScriptDocument) => ({ ...script, places: [...script.places, ...places] });

/** The header of the next call on `scope`. */
const nextHeader = (
  session: ReturnType<typeof createAgentSession>,
  model: MapModel,
  scope: SubMapId | null,
) => headerLine(model, scope, session.begin(at(model), scope));

describe('the response header', () => {
  it('names the language map texts are quoted in once the map is written in several', () => {
    const model = agentModel();
    expect(nextHeader(createAgentSession(), model, null)).not.toContain('map texts');
    const { texts } = model.main;
    const written = TextsDocument.parse({ ...texts, texts: { t1: { pol: 'Witaj', eng: 'Welcome' } } });
    model.setDocument(null, 'texts', written, ['texts']);
    expect(nextHeader(createAgentSession(), model, null)).toBe(
      'map "Dolina" | scope main | rev 0 | map texts in pol',
    );
  });

  it("names the map, the scope and the session's rev, or the map and rev alone before a scope", () => {
    const model = agentModel();
    expect(nextHeader(createAgentSession(), model, 's1')).toBe('map "Dolina" | scope s1 | rev 0');
    expect(briefHeader(model, 3)).toBe('map "Dolina" | rev 3');
  });

  it("names the player's edits, qualified on a map with sub-maps", () => {
    const model = agentModel();
    const session = createAgentSession();
    session.begin(at(model), 's1');
    editScript(model, 's1', addPlaces(point(4)));
    expect(nextHeader(session, model, 's1')).toBe(
      'map "Dolina" | scope s1 | rev 1 | 1 player edit since your last call: s1:p4 (new)',
    );
  });

  it('names the first edits and counts the rest', () => {
    const model = agentModel(undefined, { subMaps: false });
    const session = createAgentSession();
    session.begin(at(model), null);
    const extra = 5;
    const added = Array.from({ length: MAX_NAMED_EDITS + extra }, (_, n) => point(100 + n));
    editScript(model, null, addPlaces(...added));
    expect(nextHeader(session, model, null)).toMatch(
      new RegExp(
        `${added.length} player edits since your last call: p100 \\(new\\), .*p119 \\(new\\) and ${extra} more$`,
      ),
    );
  });

  it("names the layer's undone steps before the player's edits", () => {
    expect(
      headerLine(agentModel(), 's1', {
        mapChanged: false,
        rev: 4,
        undone: ['Add the quest'],
        playerEdits: [{ id: 'p4', kind: 'deleted' }],
      }),
    ).toBe(
      'map "Dolina" | scope s1 | rev 4 | the player undid your step "Add the quest" | 1 player edit since your last call: s1:p4 (deleted)',
    );
  });

  it('reports another open map once', () => {
    const session = createAgentSession();
    session.begin(at(agentModel()), null);
    expect(nextHeader(session, agentModel(), null)).toContain(' | map_changed: ');
  });
});
