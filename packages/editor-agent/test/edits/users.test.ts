import { planOf } from '@open-northland/editor/players';
import { type Rule, ScriptDocument } from '@open-northland/map-format';
import { describe, expect, it } from 'vitest';
import { rulesScript } from '../../../editor/test/fixtures/rules.js';
import { applyEdits } from '../../src/edits/index.js';
import { planEtag } from '../../src/players/index.js';
import type { MapPort } from '../../src/ports/index.js';
import { createAgentSession } from '../../src/session/index.js';
import { agentMapPort, agentModel, agentPorts, type TestPorts } from '../support/agent-map.js';

const portsOf = () => agentPorts(agentMapPort(agentModel(rulesScript(), { subMaps: false })));

function mapOf(ports: TestPorts): MapPort {
  if (ports.open === null) throw new Error('test: no map is open');
  return ports.open;
}

const apply = (ports: TestPorts, ops: readonly object[]) =>
  applyEdits(ports, createAgentSession(), { note: 'Users', ops });

/** The fixture map with `extra` rules in its first folder, its rule r4 printing counter ct1 in its
 *  objective and nothing else naming ct1. */
function countedPorts(extra: readonly Rule[] = []) {
  const base = rulesScript();
  const folders = base.folders.map((folder, at) => ({
    ...folder,
    rules: [
      ...folder.rules.map((rule) => (rule.id === 'r4' ? { ...rule, objectiveCounter: 'ct1' } : rule)),
      ...(at === 0 ? extra : []),
    ],
  }));
  const script = ScriptDocument.parse({ ...base, counters: [{ id: 'ct1', start: 0 }], folders });
  return agentPorts(agentMapPort(agentModel(script, { subMaps: false })));
}

const rulesOf = (ports: TestPorts) =>
  mapOf(ports).model.main.script.folders.flatMap((folder) => folder.rules);

describe('what names an entity a batch deletes', () => {
  it('reads a plan as the batch writes it: one it rewrites without the area takes no use of it', async () => {
    const ports = portsOf();
    const map = mapOf(ports);
    const plan = planOf(map.model.main.script, 1);
    if (plan === undefined) throw new Error('test: seat 1 has no plan');
    const { seat: _, idleArea: __, ...rest } = plan;
    const deleteArea = { op: 'delete', type: 'area', id: 'a2', uses: 'remove_lines' };
    const replace = (value: object) => ({
      op: 'replace',
      type: 'plan',
      id: '1',
      if_match: planEtag(plan),
      value,
    });

    const kept = await apply(ports, [replace({ ...rest, idleArea: 'a2', tasks: [] }), deleteArea]);
    const freed = await apply(ports, [replace({ ...rest, tasks: [] }), deleteArea]);

    expect(kept.text).toContain('ops[1].id  inUse  a2 is named by the plan of seat 1');
    expect(freed.isError, freed.text).toBe(false);
    expect(map.model.main.script.places.some((place) => place.id === 'a2')).toBe(false);
  });

  it('reads the pages as the batch leaves them: a page it deletes or rewrites names no text', async () => {
    const ports = portsOf();
    const map = mapOf(ports);
    const page = (text: string) => ({ label: 'Wieści', layout: [{ kind: 'title', text }] });
    const made = await apply(ports, [
      { op: 'create', type: 'text', as: '$t', value: { pol: 'Wróg' } },
      { op: 'create', type: 'page', value: page('$t') },
    ]);
    expect(made.isError, made.text).toBe(false);
    const etag = /pg2 page .* \| etag (\w+)/u.exec(made.text)?.[1];

    const named = await apply(ports, [{ op: 'delete', type: 'text', id: 't2' }]);
    const rewritten = await apply(ports, [
      { op: 'replace', type: 'page', id: 'pg2', if_match: etag, value: page('t1') },
      { op: 'delete', type: 'text', id: 't2' },
    ]);
    map.history.undo();
    const deleted = await apply(ports, [
      { op: 'delete', type: 'page', id: 'pg2' },
      { op: 'delete', type: 'text', id: 't2' },
    ]);

    expect(named.text).toContain('ops[0].id  inUse  t2 is named by briefing page pg2');
    expect(rewritten.isError, rewritten.text).toBe(false);
    expect(deleted.isError, deleted.text).toBe(false);
    expect(map.model.main.texts.texts.t2).toBeUndefined();
  });

  it("reads a group's views as the batch leaves the pages: one it deletes or rewrites shows nobody", async () => {
    const ports = portsOf();
    const made = await apply(ports, [
      { op: 'create', type: 'group', value: { kind: 'people', label: 'Straż', members: ['u3'] } },
    ]);
    const group = /(gp\d+) people group "Straż"/u.exec(made.text)?.[1];
    if (group === undefined) throw new Error(`test: no new group in ${made.text}`);
    const view = { label: 'Straż', layout: [{ kind: 'view', shows: { kind: 'person', group } }] };
    const shown = await apply(ports, [{ op: 'create', type: 'page', value: view }]);
    const page = /(pg\d+) page .* \| etag (\w+)/u.exec(shown.text);
    if (page === null) throw new Error(`test: no new page in ${shown.text}`);
    const [, pageId, etag] = page;
    const plain = { label: 'Straż', layout: [{ kind: 'title', text: 't1' }] };

    const named = await apply(ports, [{ op: 'delete', type: 'unit', id: 'u3' }]);
    const rewritten = await apply(ports, [
      { op: 'replace', type: 'page', id: pageId, if_match: etag, value: plain },
      { op: 'delete', type: 'unit', id: 'u3' },
    ]);
    mapOf(ports).history.undo();
    const deleted = await apply(ports, [
      { op: 'delete', type: 'page', id: pageId },
      { op: 'delete', type: 'group', id: group },
    ]);

    expect(named.text).toContain(
      `ops[0].id  inUse  u3 is the last member of ${group}, which briefing page ${pageId} (a view of it) name`,
    );
    expect(rewritten.isError, rewritten.text).toBe(false);
    expect(deleted.isError, deleted.text).toBe(false);
  });

  it('reads a rule a random switch-on draws among as named, as a switch-on naming it is', async () => {
    const win = [{ kind: 'winMatch', seat: 0 }] as const;
    const ports = countedPorts([
      {
        id: 'r90',
        require: 'all',
        conditions: [],
        actions: [{ kind: 'switchOnRandomRules', rules: ['r91', 'r92'], count: 1 }],
      },
      { id: 'r91', require: 'all', conditions: [], actions: [...win] },
      { id: 'r92', require: 'all', conditions: [], actions: [...win] },
    ]);

    const named = await apply(ports, [{ op: 'delete', type: 'rule', id: 'r91' }]);

    expect(named.text).toContain('ops[0].id  inUse  r91 is named by r90 (switchOnRandomRules)');
    expect(rulesOf(ports).find((rule) => rule.id === 'r90')?.actions).toEqual([
      { kind: 'switchOnRandomRules', rules: ['r91', 'r92'], count: 1 },
    ]);
  });

  it("reads a rule's objective counter as a use of the counter, which a patch clearing it frees", async () => {
    const ports = countedPorts();
    const deleteCounter = { op: 'delete', type: 'counter', id: 'ct1', uses: 'remove_lines' };

    const named = await apply(ports, [deleteCounter]);
    const freed = await apply(ports, [
      { op: 'patch', type: 'rule', id: 'r4', value: { objectiveCounter: null } },
      deleteCounter,
    ]);

    expect(named.text).toContain(
      'ops[0].id  inUse  ct1 is named by the objective counter of r4, which "uses": "remove_lines" cannot take away',
    );
    expect(freed.isError, freed.text).toBe(false);
    expect(mapOf(ports).model.main.script.counters ?? []).toEqual([]);
    expect(rulesOf(ports).find((rule) => rule.id === 'r4')?.objectiveCounter).toBeUndefined();
  });
});
