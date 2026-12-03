import type { ScriptDocument } from '@open-northland/map-format';
import { describe, expect, it } from 'vitest';
import { applyEdits } from '../../src/edits/index.js';
import type { MapPort } from '../../src/ports/index.js';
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

describe('rule ops', () => {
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
    expect(reply.text).toMatch(/\n {2}etag [0-9a-f]{12} \| changed: label, repeat\n/);
    expect(reply.text).toContain(
      'note: r4: A repeating rule whose every condition must hold gets the default pause',
    );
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
