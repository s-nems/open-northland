import { ScriptDocument } from '@open-northland/map-format';
import { describe, expect, it } from 'vitest';
import { rulesScript } from '../../../../editor/test/fixtures/rules.js';
import { applyEdits } from '../../../src/edits/index.js';
import { endingEtag } from '../../../src/players/index.js';
import type { MapPort } from '../../../src/ports/index.js';
import { createAgentSession } from '../../../src/session/index.js';
import { agentMapPort, agentModel, agentPorts, type TestPorts } from '../../support/agent-map.js';

const portsOf = () => agentPorts(agentMapPort(agentModel(rulesScript(), { subMaps: false })));

function mapOf(ports: TestPorts): MapPort {
  if (ports.open === null) throw new Error('test: no map is open');
  return ports.open;
}

const apply = (ports: TestPorts, ops: readonly object[]) =>
  applyEdits(ports, createAgentSession(), { note: 'Ending', ops });

const etagOf = (map: MapPort) => endingEtag({ editor: map.model.editor, script: map.model.main.script });

describe('apply_edits ending', () => {
  it("replaces the ending as the editor's choice does, writing its rule in a folder of its own", async () => {
    const ports = portsOf();
    const map = mapOf(ports);
    const folders = map.model.main.script.folders.length;
    const reply = await apply(ports, [
      { op: 'replace', type: 'ending', if_match: etagOf(map), value: { choice: 'soldiers', amount: 40 } },
    ]);
    expect(reply.isError).toBe(false);
    expect(reply.text).toContain('ending: Player 0 wins once it has 40 soldiers.');
    expect(reply.text).toContain(
      'A win (winMatch) or a loss (loseMatch) is still declared in 1 other played rule beside the ending "soldiers", which decides the match too; the ending leaves them as they are.',
    );
    expect(map.model.editor.ending).toEqual({ choice: 'soldiers', folder: 'f3' });
    expect(map.model.main.script.folders).toHaveLength(folders + 1);
  });

  it('writes main buildings any seat may share, and refuses a seat it does not name or a unit that is no building', async () => {
    const ports = portsOf();
    const map = mapOf(ports);
    const refused = await apply(ports, [
      {
        op: 'replace',
        type: 'ending',
        if_match: etagOf(map),
        value: {
          choice: 'mainBuilding',
          buildings: [
            { seat: 7, unit: 'u2' },
            { seat: 1, unit: 'u1' },
          ],
        },
      },
    ]);
    expect(refused.text).toContain(
      'ops[0].value.buildings[0].seat  invalidValue  got 7. A main building ending names each of seats 0, 1, 2 once.',
    );
    expect(refused.text).toContain(
      'ops[0].value.buildings[1].unit  invalidValue  got "u1". It takes a placed building\'s unit id "u<n>".',
    );
    const shared = [
      { seat: 1, unit: 'u2' },
      { seat: 2, unit: 'u2' },
    ];
    const reply = await apply(ports, [
      {
        op: 'replace',
        type: 'ending',
        if_match: etagOf(map),
        value: { choice: 'mainBuilding', buildings: shared },
      },
    ]);
    expect(reply.isError, reply.text).toBe(false);
    expect(reply.text).toContain(
      'ending: A seat loses once its main building falls: seat 1 by u2, seat 2 by u2; player 0 wins once every rival with a main building lost.',
    );
    expect(map.model.main.script.folders.at(-1)?.rules).toHaveLength(3);
  });

  it('says why the eliminate ending leaves each seat out, and why a neutral seat still counts', async () => {
    const script = rulesScript();
    const seats = [
      { seat: 0, control: 'human', tribe: 'viking', color: 'blue' },
      { seat: 1, control: 'computer', tribe: 'viking', color: 'red', neverDies: true },
      { seat: 2, control: 'none', tribe: 'frank', color: 'yellow' },
      { seat: 3, control: 'computer', tribe: 'frank', color: 'green' },
      { seat: 4, control: 'computer', tribe: 'frank', color: 'white' },
    ] as const;
    const relations = [
      { from: 0, to: 3, stance: 'friend' },
      { from: 3, to: 0, stance: 'friend' },
    ] as const;
    const model = agentModel(ScriptDocument.parse({ ...script, seats, relations }), { subMaps: false });
    const ports = agentPorts(agentMapPort(model));
    const map = mapOf(ports);
    const reply = await apply(ports, [
      { op: 'replace', type: 'ending', if_match: etagOf(map), value: { choice: 'eliminate' } },
    ]);
    expect(reply.isError, reply.text).toBe(false);
    expect(reply.text).toContain(
      'ending: Player 0 wins once player 4 is defeated (out of people: search_catalogue concept seats). Not waited for: seat 2 out of the match (closed); seat 1 never dies (neverDies), so the game never counts it defeated; seat 3 friends with player 0 both ways at the start. Seat 4 counts though not at enmity both ways with player 0: only friendship both ways exempts a seat.',
    );
  });

  it('refuses a stale etag with the ending as it stands, and a choice the kind of map does not offer', async () => {
    const ports = portsOf();
    const map = mapOf(ports);
    const before = map.model.main.script;
    const stale = await apply(ports, [
      { op: 'replace', type: 'ending', if_match: 'abc', value: { choice: 'eliminate' } },
    ]);
    expect(stale.isError).toBe(true);
    expect(stale.text).toContain(`stale`);
    expect(stale.text).toContain(`etag ${etagOf(map)} json {"choice":"ownRules"}`);
    expect(map.model.main.script).toBe(before);

    map.model.setEditor({ ...map.model.editor, kind: 'skirmish' }, ['rules']);
    const offered = await apply(ports, [
      {
        op: 'replace',
        type: 'ending',
        if_match: etagOf(map),
        value: { choice: 'timeLimit', seconds: 600, outcome: 'won' },
      },
    ]);
    expect(offered.text).toContain(
      'ops[0].value.choice  endingNotOffered  got "timeLimit" on a skirmish. A skirmish offers eliminate, goods, inhabitants, soldiers, mainBuilding, ownRules.',
    );
  });

  it("refuses beside an ending replace the ops on the ending's folder and its rules, which it rewrites", async () => {
    const ports = portsOf();
    const map = mapOf(ports);
    await apply(ports, [
      { op: 'replace', type: 'ending', if_match: etagOf(map), value: { choice: 'soldiers', amount: 40 } },
    ]);
    const before = map.model.main.script;
    const ending = (more: object) => [
      { op: 'replace', type: 'ending', if_match: etagOf(map), value: { choice: 'ownRules' } },
      more,
    ];

    const named = await apply(
      ports,
      ending({ op: 'add_lines', id: 'r1', actions: [{ kind: 'switchOffRule', rule: 'r6' }] }),
    );
    const created = await apply(
      ports,
      ending({ op: 'create', type: 'rule', value: { folder: 'f3', actions: [] } }),
    );
    const patched = await apply(
      ports,
      ending({ op: 'patch', type: 'rule', id: 'r6', value: { label: 'Mine' } }),
    );

    expect([named, created, patched].map((reply) => reply.text.split('\n').slice(2))).toEqual([
      [
        'ops[0]  endingFolder  r1 names r6, a rule of the folder f3 the editor wrote for the ending, which ops[0] rewrites. Send the ending in a call of its own, then write the rules it leaves.',
      ],
      [
        'ops[0]  endingFolder  new rule r7 goes into the folder f3 the editor wrote for the ending, which ops[0] rewrites. Send the ending in a call of its own, then write the rules it leaves.',
      ],
      [
        'ops[1].id  endingFolder  r6 is in the folder f3 the editor wrote for the ending, which ops[0] rewrites. Send the ending in a call of its own, then write the rules it leaves.',
      ],
    ]);
    expect(map.model.main.script).toBe(before);
  });

  it("refuses beside an ending replace a qualified id of its folder's rules, a move into it and a deletion that fills it", async () => {
    const ports = agentPorts(agentMapPort(agentModel(rulesScript())));
    const map = mapOf(ports);
    const call = (ops: readonly object[]) =>
      applyEdits(ports, createAgentSession(), { scope: 'main', note: 'Ending', ops });
    await call([
      { op: 'replace', type: 'ending', if_match: etagOf(map), value: { choice: 'soldiers', amount: 40 } },
    ]);
    const filled = await call([
      { op: 'create', type: 'folder', as: '$f', value: { label: 'Later' } },
      { op: 'create', type: 'rule', value: { folder: '$f', actions: [] } },
    ]);
    expect(filled.isError, filled.text).toBe(false);
    const before = map.model.main.script;
    const ending = { op: 'replace', type: 'ending', if_match: etagOf(map), value: { choice: 'ownRules' } };

    const replies = await Promise.all([
      call([ending, { op: 'patch', type: 'rule', id: 'main:r6', value: { label: 'Mine' } }]),
      call([{ op: 'move', id: 'r3', folder: 'main:f3' }, ending]),
      call([ending, { op: 'move', id: 'r3', after: 'main:r6' }]),
      call([ending, { op: 'delete', type: 'folder', id: 'f4' }]),
    ]);

    expect(replies.map((reply) => reply.text.split('\n').slice(2))).toEqual([
      [
        'ops[1].id  endingFolder  r6 is in the folder f3 the editor wrote for the ending, which ops[0] rewrites. Send the ending in a call of its own, then write the rules it leaves.',
      ],
      [
        'ops[0]  endingFolder  r3 moves into the folder f3 the editor wrote for the ending, which ops[1] rewrites. Send the ending in a call of its own, then write the rules it leaves.',
      ],
      [
        'ops[1]  endingFolder  r3 moves into the folder f3 the editor wrote for the ending, which ops[0] rewrites. Send the ending in a call of its own, then write the rules it leaves.',
      ],
      [
        'ops[1].id  endingFolder  deleting f4 moves its rules into the folder f3 the editor wrote for the ending, which ops[0] rewrites. Send the ending in a call of its own, then write the rules it leaves.',
      ],
    ]);
    expect(map.model.main.script).toBe(before);
  });

  it('follows the folder deletions in the order they apply: an empty folder gone first lets the next one fill the ending folder', async () => {
    const ports = agentPorts(agentMapPort(agentModel(rulesScript())));
    const map = mapOf(ports);
    const call = (ops: readonly object[]) =>
      applyEdits(ports, createAgentSession(), { scope: 'main', note: 'Ending', ops });
    await call([
      { op: 'replace', type: 'ending', if_match: etagOf(map), value: { choice: 'soldiers', amount: 40 } },
    ]);
    const filled = await call([
      { op: 'create', type: 'folder', value: { label: 'Empty' } },
      { op: 'create', type: 'folder', as: '$full', value: { label: 'Full' } },
      { op: 'create', type: 'rule', value: { folder: '$full', actions: [] } },
    ]);
    expect(filled.isError, filled.text).toBe(false);
    const before = map.model.main.script;
    const ending = { op: 'replace', type: 'ending', if_match: etagOf(map), value: { choice: 'ownRules' } };

    const emptyFirst = await call([
      ending,
      { op: 'delete', type: 'folder', id: 'f4' },
      { op: 'delete', type: 'folder', id: 'f5' },
    ]);
    const fullFirst = await call([
      ending,
      { op: 'delete', type: 'folder', id: 'f5' },
      { op: 'delete', type: 'folder', id: 'f4' },
    ]);

    expect(emptyFirst.text.split('\n').slice(2)).toEqual([
      'ops[2].id  endingFolder  deleting f5 moves its rules into the folder f3 the editor wrote for the ending, which ops[0] rewrites. Send the ending in a call of its own, then write the rules it leaves.',
    ]);
    expect(fullFirst.text.split('\n').slice(2)).toEqual([
      'ops[2].id  endingFolder  deleting f4 moves its rules into the folder f3 the editor wrote for the ending, which ops[0] rewrites. Send the ending in a call of its own, then write the rules it leaves.',
    ]);
    expect(map.model.main.script).toBe(before);
  });
});
