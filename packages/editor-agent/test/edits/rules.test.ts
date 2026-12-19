import { ScriptDocument } from '@open-northland/map-format';
import { describe, expect, it } from 'vitest';
import { rulesScript } from '../../../editor/test/fixtures/rules.js';
import { applyEdits } from '../../src/edits/index.js';
import type { MapPort } from '../../src/ports/index.js';
import { readScript } from '../../src/reads/script.js';
import { etagOf } from '../../src/script/index.js';
import { createAgentSession } from '../../src/session/index.js';
import { agentMapPort, agentModel, agentPorts, type TestPorts } from '../support/agent-map.js';

const portsOf = () => agentPorts(agentMapPort(agentModel(undefined, { subMaps: false })));

function mapOf(ports: TestPorts): MapPort {
  if (ports.open === null) throw new Error('test: no map is open');
  return ports.open;
}

const apply = (ports: TestPorts, ...ops: readonly object[]) =>
  applyEdits(ports, createAgentSession(), { note: 'Rules', ops });

/** Each folder of `script` with the ids of its rules. */
const layout = (script: ScriptDocument) =>
  script.folders.map((folder) => [folder.id, folder.rules.map((rule) => rule.id)]);

const ruleOf = (script: ScriptDocument, id: string) =>
  script.folders.flatMap((folder) => folder.rules).find((rule) => rule.id === id);

/** The fixture map with counter ct1, whose value r4's objective prints beside a two-minute countdown. */
function countedPorts() {
  const base = rulesScript();
  const folders = base.folders.map((folder) => ({
    ...folder,
    rules: folder.rules.map((rule) =>
      rule.id === 'r4' ? { ...rule, objectiveCounter: 'ct1', objectiveCountdown: { seconds: 120 } } : rule,
    ),
  }));
  const script = ScriptDocument.parse({ ...base, counters: [{ id: 'ct1', start: 0 }], folders });
  return agentPorts(agentMapPort(agentModel(script, { subMaps: false })));
}

describe('rule ops', () => {
  it("reports every problem of a rule at once: its header's and every line's", async () => {
    const reply = await apply(portsOf(), {
      op: 'create',
      type: 'rule',
      value: {
        require: 'most',
        actions: [
          { kind: 'bogusKind' },
          { kind: 'showInfoText', seat: 0, text: 't1' },
          { kind: 'sendGroup', group: 'gp200' },
          { kind: 'sendGroup', group: 'gb300', destination: 5 },
        ],
      },
    });
    expect(reply.text.split('\n').slice(1, 2)).toEqual(['Nothing was applied. 6 problems in 1 op.']);
    for (const row of [
      'ops[0].value.require  invalidValue',
      'ops[0].value.actions[0].kind  unknownKind',
      'ops[0].value.actions[1].infoLine  missingField',
      'ops[0].value.actions[2].destination  missingField',
      'ops[0].value.actions[3].destination  invalidValue',
      'ops[0].value.actions[3].group  wrongKind',
    ])
      expect(reply.text).toContain(row);
  });

  it('prints the etag and the rule to build on when a replace has no if_match', async () => {
    const ports = portsOf();
    const r1 = ruleOf(mapOf(ports).model.main.script, 'r1');
    const reply = await apply(ports, { op: 'replace', type: 'rule', id: 'r1', value: { active: true } });
    expect(reply.text).toContain(
      `ops[0].if_match  missingField  a replace needs the etag r1 was read with. Now: etag ${r1 === undefined ? '' : etagOf(r1)} json {"id":"r1",`,
    );
  });

  it('moves a rule without a type, before or after another rule', async () => {
    const ports = portsOf();
    const map = mapOf(ports);

    const after = await apply(ports, { op: 'move', id: 'r1', after: 'r2' });
    expect(after.isError).toBe(false);
    expect(layout(map.model.main.script)[0]).toEqual(['f1', ['r2', 'r1', 'r3']]);

    await apply(ports, { op: 'move', id: 'r3', after: 'r4' });
    expect(layout(map.model.main.script)).toEqual([
      ['f1', ['r2', 'r1']],
      ['f2', ['r4', 'r3', 'r5']],
    ]);
    const both = await apply(ports, { op: 'move', id: 'r1', after: 'r2', before: 'r2' });
    expect(both.text).toContain('ops[0].after  invalidValue  A move names before or after, not both.');
  });

  it('names the ops an op word of other tools stands for', async () => {
    const reply = await apply(portsOf(), { op: 'update', type: 'rule', id: 'r1', value: {} });
    expect(reply.text).toContain(
      'ops[0].op  unknownOp  got "update". Use patch to write the fields given, replace to write a whole entity with if_match, or set_fields to change fields of one rule line. Ops: create,',
    );
  });

  it('refuses deleting a rule other rules name until the op deletes their lines with it', async () => {
    const ports = portsOf();
    const map = mapOf(ports);

    const refused = await apply(ports, { op: 'delete', type: 'rule', id: 'r3' });
    const applied = await apply(ports, { op: 'delete', type: 'rule', id: 'r3', uses: 'remove_lines' });

    expect(refused.text).toContain(
      'ops[0].id  inUse  r3 is named by r2 (switchOnRule), r4 (ruleLastHeld). Write "uses": "remove_lines"',
    );
    expect(applied.isError).toBe(false);
    expect(applied.text).toContain(
      'note: r4 lost its last condition with the deletion and now fires as soon as it is on.',
    );
    const { script } = map.model.main;
    expect(ruleOf(script, 'r3')).toBeUndefined();
    expect(ruleOf(script, 'r2')?.actions.map((line) => line.kind)).toEqual(['openTribute', 'setSignal']);
    expect(ruleOf(script, 'r4')?.conditions).toEqual([]);
  });

  it("moves a rule in front of another, into that rule's folder, and refuses a before of another folder", async () => {
    const ports = portsOf();
    const map = mapOf(ports);

    const refused = await apply(ports, { op: 'move', type: 'rule', id: 'r1', folder: 'f1', before: 'r5' });
    const applied = await apply(ports, { op: 'move', type: 'rule', id: 'r1', before: 'r5' });

    expect(refused.text).toContain('ops[0].before  invalidValue  got "r5", which stands in f2, not in f1.');
    expect(applied.text).toContain('moved to f2, before r5');
    expect(layout(map.model.main.script)).toEqual([
      ['f1', ['r2', 'r3']],
      ['f2', ['r4', 'r1', 'r5']],
    ]);
  });

  it('patches header fields, reads back the pacing it gives and names what changed', async () => {
    const ports = portsOf();

    const reply = await apply(ports, {
      op: 'patch',
      type: 'rule',
      id: 'r4',
      value: { label: 'End', repeat: true },
    });

    expect(reply.isError).toBe(false);
    expect(reply.text).toMatch(
      /\nr4 label unset -> "End", repeat false -> \{"pause":60\} \| etag [0-9a-f]{12}\n/,
    );
    expect(reply.text).toContain(
      'note: r4: A repeating rule whose every condition must hold gets the default pause',
    );
  });

  it('notes a rule written with conditions and no actions, which still fires, and ticks an objective', async () => {
    const ports = portsOf();
    const created = await apply(ports, {
      op: 'create',
      type: 'rule',
      value: { conditions: [{ kind: 'seatDefeated', seat: 2 }] },
    });
    const emptied = await apply(
      ports,
      { op: 'remove_line', id: 'r5', list: 'actions', index: 0, expect: { kind: 'setWeather' } },
      { op: 'remove_line', id: 'r5', list: 'actions', index: 0, expect: { kind: 'switchOnRule' } },
      { op: 'remove_line', id: 'r5', list: 'actions', index: 0, expect: { kind: 'sendGroup' } },
    );

    const objective = await apply(ports, {
      op: 'create',
      type: 'rule',
      value: { visible: true, objective: 't1', conditions: [{ kind: 'seatDefeated', seat: 2 }] },
    });

    expect(created.text).toMatch(
      /\nnote: r\d+ has no actions yet: when its conditions hold it fires and only switches itself off, which ruleActive and ruleLastHeld of other rules read\.\n/,
    );
    const divider = await apply(ports, {
      op: 'create',
      type: 'rule',
      value: { label: '--- Act 2 ---', active: false, conditions: [{ kind: 'never' }] },
    });
    expect(divider.isError, divider.text).toBe(false);
    expect(divider.text).not.toContain('has no actions yet');
    expect(emptied.text).toContain('note: r5 has no actions yet: when its conditions hold it fires');
    expect(objective.text).toMatch(
      /\nnote: r\d+ is an objective with no actions: when its conditions hold it fires, its objective is ticked done, and nothing else happens\.\n/,
    );
  });

  it("writes the one seat that sees a rule's objective, keeps it through a patch and clears it with null", async () => {
    const ports = countedPorts();
    const { model } = mapOf(ports);
    const r4 = () => ruleOf(model.main.script, 'r4');
    const patch = (value: Record<string, unknown>) =>
      apply(ports, { op: 'patch', type: 'rule', id: 'r4', value });

    expect((await patch({ objectiveSeat: 1 })).isError).toBe(false);
    expect((await patch({ label: 'Renamed' })).isError).toBe(false);
    expect(r4()?.objectiveSeat).toBe(1);
    expect((await patch({ objectiveSeat: null })).isError).toBe(false);
    expect(r4()?.objectiveSeat).toBeUndefined();
  });

  it('writes a rule for each seat whose seat fields take thisSeat, which a replace of its JSON keeps and running once refuses', async () => {
    const ports = portsOf();
    const { model } = mapOf(ports);
    const reveal = { kind: 'revealArea', seat: 'thisSeat', area: 'wholeMap' };
    const value = { seats: [2, 0], objectiveSeat: 'thisSeat', actions: [reveal] };
    const made = await apply(ports, { op: 'create', type: 'rule', as: '$each', value });
    expect(made.isError, made.text).toBe(false);
    const id = /\$each=(r\d+)/u.exec(made.text)?.[1] ?? '';
    const stored = ruleOf(model.main.script, id);
    expect(stored).toMatchObject({ seats: [0, 2], objectiveSeat: 'thisSeat', actions: [reveal] });
    expect(made.text).toContain(`${id} [on, seats [0,2], objectiveSeat thisSeat]`);

    const full = readScript(ports, createAgentSession(), { ids: [id], detail: 'full' }).text;
    const json = JSON.parse(/^json (.*)$/mu.exec(full)?.[1] ?? '{}');
    const etag = /^etag (\w+)$/mu.exec(full)?.[1];
    expect(json).toMatchObject({ seats: [0, 2], objectiveSeat: 'thisSeat' });
    const replaced = await apply(ports, { op: 'replace', type: 'rule', id, if_match: etag, value: json });
    expect(replaced.isError, replaced.text).toBe(false);
    expect(ruleOf(model.main.script, id)).toEqual(stored);

    const once = await apply(ports, { op: 'patch', type: 'rule', id, value: { seats: null } });
    expect(once.isError).toBe(true);
    expect(once.text).toContain('references.thisSeatOutside');
  });

  it("keeps a rule's objective counter and countdown through a patch, and writes them by id, $name or null", async () => {
    const ports = countedPorts();
    const { model } = mapOf(ports);
    const r4 = () => ruleOf(model.main.script, 'r4');

    const renamed = await apply(ports, { op: 'patch', type: 'rule', id: 'r4', value: { label: 'Renamed' } });
    expect(renamed.isError, renamed.text).toBe(false);
    expect(r4()).toMatchObject({
      label: 'Renamed',
      objectiveCounter: 'ct1',
      objectiveCountdown: { seconds: 120 },
    });

    const made = await apply(
      ports,
      { op: 'create', type: 'counter', as: '$kills', value: { label: 'Kills' } },
      {
        op: 'create',
        type: 'rule',
        as: '$goal',
        value: { objective: 't1', objectiveCounter: '$kills', objectiveCountdown: { seconds: 60 } },
      },
    );
    expect(made.isError, made.text).toBe(false);
    const goal = /\$goal=(r\d+)/u.exec(made.text)?.[1] ?? '';
    expect(ruleOf(model.main.script, goal)).toMatchObject({
      objectiveCounter: 'ct2',
      objectiveCountdown: { seconds: 60 },
    });

    const refused = await apply(ports, {
      op: 'create',
      type: 'rule',
      value: { objectiveCounter: 'ct9', objectiveCountdown: { seconds: 0 } },
    });
    expect(refused.text).toContain('ops[0].value.objectiveCounter  unknownId  got "ct9".');
    expect(refused.text).toContain('ops[0].value.objectiveCountdown  invalidValue');

    const cleared = await apply(ports, {
      op: 'patch',
      type: 'rule',
      id: 'r4',
      value: { objectiveCounter: null, objectiveCountdown: null },
    });
    expect(cleared.text).toContain(
      'r4 objectiveCounter "ct1" -> unset, objectiveCountdown {"seconds":120} -> unset',
    );
    expect(r4()).not.toHaveProperty('objectiveCounter');
    expect(r4()).not.toHaveProperty('objectiveCountdown');
  });

  it('refuses two ops that write one rule', async () => {
    const reply = await apply(
      portsOf(),
      { op: 'patch', type: 'rule', id: 'r2', value: { label: 'Go' } },
      { op: 'delete', type: 'rule', id: 'r2' },
    );

    expect(reply.text).toContain('ops[1].id  sameTarget  ops[0] already patches r2; write one op per rule');
  });
});
