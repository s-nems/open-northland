import * as editorRules from '@open-northland/editor/rules';
import type { ActionLine, ScriptDocument } from '@open-northland/map-format';
import { describe, expect, it } from 'vitest';
import { rulesScript } from '../../../editor/test/fixtures/rules.js';
import { applyEdits } from '../../src/edits/index.js';
import type { MapPort } from '../../src/ports/index.js';
import { createAgentSession } from '../../src/session/index.js';
import { agentMapPort, agentModel, agentPorts, type TestPorts } from '../support/agent-map.js';

/** Two stance lines the editor reads as one action row. */
const WAR: readonly ActionLine[] = [
  { kind: 'setStance', from: 0, to: 2, stance: 'enemy' },
  { kind: 'setStance', from: 2, to: 0, stance: 'enemy' },
];

/** The fixture script with r4's actions led by the stance row. */
function stanceScript(): ScriptDocument {
  return editorRules.withRule(rulesScript(), 'r4', (rule) => ({
    ...rule,
    actions: [...WAR, ...rule.actions],
  }));
}

const portsOf = (script: ScriptDocument = rulesScript()) =>
  agentPorts(agentMapPort(agentModel(script, { subMaps: false })));

function mapOf(ports: TestPorts): MapPort {
  if (ports.open === null) throw new Error('test: no map is open');
  return ports.open;
}

const apply = (ports: TestPorts, ops: readonly object[]) =>
  applyEdits(ports, createAgentSession(), { note: 'Edit lines', ops });

function ruleOf(map: MapPort, id: string) {
  const rule = map.model.main.script.folders.flatMap((folder) => folder.rules).find((each) => each.id === id);
  if (rule === undefined) throw new Error(`test: no rule ${id}`);
  return rule;
}

describe('apply_edits line ops', () => {
  it('sets the fields of the line expect matches and checks the result like a written line', async () => {
    const ports = portsOf();
    const map = mapOf(ports);

    const reply = await apply(ports, [
      {
        op: 'set_fields',
        id: 'r3',
        list: 'conditions',
        index: 0,
        expect: { kind: 'seatDefeated' },
        set: { seat: 1 },
      },
    ]);
    const unknown = await apply(ports, [
      {
        op: 'set_fields',
        id: 'r2',
        list: 'actions',
        index: 2,
        expect: { kind: 'switchOnRule' },
        set: { rule: 'r99' },
      },
    ]);

    expect(reply.isError).toBe(false);
    expect(ruleOf(map, 'r3').conditions).toEqual([
      { kind: 'seatDefeated', seat: 1 },
      { kind: 'timePassed', seconds: 60 },
    ]);
    expect(unknown.text).toContain('ops[0].set.rule  unknownId');
  });

  it('refuses a line that differs from expect, showing it and where a matching one stands', async () => {
    const ports = portsOf();
    const map = mapOf(ports);
    const before = map.model.main.script;

    const reply = await apply(ports, [
      {
        op: 'remove_line',
        id: 'r2',
        list: 'actions',
        index: 0,
        expect: { kind: 'setSignal', signal: 'sg1' },
      },
    ]);

    expect(reply.text).toContain(
      'ops[0].expect  lineMismatch  actions[0] of r2 is {"kind":"openTribute","tribute":"tr1","from":0,"to":1,"text":"t1"}, not the line expect describes. A line matching expect stands at actions[1].',
    );
    expect(map.model.main.script).toBe(before);
  });

  it('addresses an action row by its first line and removes the whole row', async () => {
    const ports = portsOf(stanceScript());
    const map = mapOf(ports);

    const inside = await apply(ports, [
      {
        op: 'set_fields',
        id: 'r4',
        list: 'actions',
        index: 1,
        expect: { kind: 'setStance' },
        set: { stance: 'friend' },
      },
    ]);
    const removed = await apply(ports, [
      {
        op: 'remove_line',
        id: 'r4',
        list: 'actions',
        index: 0,
        expect: { kind: 'setStance', from: 0, to: 2 },
      },
    ]);

    expect(inside.text).toContain(
      'ops[0].index  continuationLine  actions[1] continues the row that starts at actions[0]; address the row by its first line, index 0.',
    );
    expect(removed.text).toContain('note: r4: actions[0] was removed with the line that continues its row.');
    expect(ruleOf(map, 'r4').actions).toEqual([{ kind: 'winMatch', seat: 0 }]);
  });

  it('names the field a misnamed set key meant, though the stored line holds that field', async () => {
    const reply = await apply(portsOf(stanceScript()), [
      {
        op: 'set_fields',
        id: 'r4',
        list: 'actions',
        index: 0,
        expect: { kind: 'setStance' },
        set: { stanse: 'friend' },
      },
    ]);
    expect(reply.text).toContain(
      'ops[0].set.stanse  unknownKey  got key "stanse". Did you mean stance? setStance takes:',
    );
  });

  it("adds lines beside a player's edit of the same rule made after the agent read it", async () => {
    const ports = portsOf();
    const map = mapOf(ports);
    const added = editorRules.addLine(map.model.main.script, 'r2', {
      list: 'actions',
      line: { kind: 'winMatch', seat: 1 },
    });
    map.model.setDocument(null, 'script', added.script, ['rules']);

    const reply = await apply(ports, [
      { op: 'add_lines', id: 'r2', actions: [{ kind: 'switchOffRule', rule: 'r5' }] },
    ]);

    expect(reply.isError).toBe(false);
    expect(ruleOf(map, 'r2').actions.slice(-2)).toEqual([
      { kind: 'winMatch', seat: 1 },
      { kind: 'switchOffRule', rule: 'r5' },
    ]);
  });

  it('applies line ops of one rule in order, each on the rule the ones before left', async () => {
    const ports = portsOf();
    const map = mapOf(ports);

    const reply = await apply(ports, [
      { op: 'remove_line', id: 'r2', list: 'actions', index: 0, expect: { kind: 'openTribute' } },
      {
        op: 'set_fields',
        id: 'r2',
        list: 'actions',
        index: 0,
        expect: { kind: 'setSignal' },
        set: { raised: false },
      },
      { op: 'add_lines', id: 'r2', at: 0, actions: [{ kind: 'switchOffRule', rule: 'r5' }] },
    ]);

    expect(reply.isError).toBe(false);
    const [removed, set, added] = reply.text.split('\n').slice(2, 5);
    expect(removed).toBe('r2 - actions[0] openTribute tribute=no. 0 (tr1) from=0 to=1 text="Witaj" (t1)');
    expect(set).toBe('r2 actions[0] setSignal raised true -> false');
    expect(added).toMatch(/^r2 \+ actions\[0\] switchOffRule rule=r5 \| etag [0-9a-f]{12}$/);
    expect(ruleOf(map, 'r2').actions).toEqual([
      { kind: 'switchOffRule', rule: 'r5' },
      { kind: 'setSignal', seat: 1, signal: 'sg1', raised: false },
      { kind: 'switchOnRule', rule: 'r3' },
    ]);
    expect(map.history.undo()).not.toBeNull();
    expect(map.history.undo()).toBeNull();
  });

  it('reports how a rule reads back once a line added with at stands in its place', async () => {
    const ports = portsOf(
      editorRules.withRule(rulesScript(), 'r3', (rule) => ({
        ...rule,
        conditions: [
          { kind: 'seatDefeated', seat: 2 },
          { kind: 'always' },
          { kind: 'timePassed', seconds: 60 },
        ],
      })),
    );
    const map = mapOf(ports);

    const reply = await apply(ports, [
      { op: 'add_lines', id: 'r3', at: 1, conditions: [{ kind: 'timePassed', seconds: 10 }] },
    ]);

    expect(ruleOf(map, 'r3').conditions).toEqual([
      { kind: 'seatDefeated', seat: 2 },
      { kind: 'timePassed', seconds: 10 },
      { kind: 'always' },
    ]);
    expect(reply.text).toContain(
      'note: r3: the editor took out its pause for the new time condition; it reads back as repeat true.',
    );
  });

  it('applies a patch of a rule header and line ops of the same rule in one batch, the patch first', async () => {
    const ports = portsOf();
    const map = mapOf(ports);

    const reply = await apply(ports, [
      { op: 'add_lines', id: 'r2', actions: [{ kind: 'switchOffRule', rule: 'r5' }] },
      { op: 'patch', type: 'rule', id: 'r2', value: { label: 'Danina' } },
      { op: 'remove_line', id: 'r2', list: 'actions', index: 0, expect: { kind: 'openTribute' } },
    ]);
    const replaced = await apply(ports, [
      { op: 'patch', type: 'rule', id: 'r2', value: { label: 'Again' } },
      { op: 'patch', type: 'rule', id: 'r2', value: { active: true } },
    ]);

    expect(reply.isError).toBe(false);
    expect(ruleOf(map, 'r2')).toMatchObject({
      label: 'Danina',
      actions: [
        { kind: 'setSignal', seat: 1, signal: 'sg1', raised: true },
        { kind: 'switchOnRule', rule: 'r3' },
        { kind: 'switchOffRule', rule: 'r5' },
      ],
    });
    expect(map.history.undo()).not.toBeNull();
    expect(map.history.undo()).toBeNull();
    expect(replaced.text).toContain('ops[1].id  sameTarget  ops[0] already patches r2');
  });

  it('refuses a second interval and reports a pause the new time condition takes out', async () => {
    const ports = portsOf(
      editorRules.withRule(rulesScript(), 'r5', (rule) => ({
        ...rule,
        require: 'all',
        conditions: [{ kind: 'timePassed', seconds: 30 }, { kind: 'always' }],
        repeat: true,
      })),
    );
    const map = mapOf(ports);
    const timer = { kind: 'timePassed', seconds: 10 };

    const second = await apply(ports, [{ op: 'add_lines', id: 'r5', conditions: [timer] }]);
    const paced = await apply(ports, [{ op: 'add_lines', id: 'r3', conditions: [timer] }]);

    expect(second.text).toContain(
      'ops[0].conditions[0]  oneInterval  r5 repeats on an interval (repeat {"every":30})',
    );
    expect(paced.isError).toBe(false);
    expect(paced.text).toContain(
      'note: r3: the editor took out its pause for the new time condition; it reads back as repeat {"every":10}.',
    );
    expect(ruleOf(map, 'r3').conditions).toContainEqual(timer);
  });
});
