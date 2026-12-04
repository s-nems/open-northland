import { describe, expect, it } from 'vitest';
import { rulesScript } from '../../../editor/test/fixtures/rules.js';
import { applyEdits } from '../../src/edits/index.js';
import type { MapPort } from '../../src/ports/index.js';
import { createAgentSession } from '../../src/session/index.js';
import { agentMapPort, agentModel, agentPorts, type TestPorts } from '../support/agent-map.js';

const portsOf = () => agentPorts(agentMapPort(agentModel(rulesScript(), { subMaps: false })));

function mapOf(ports: TestPorts): MapPort {
  if (ports.open === null) throw new Error('test: no map is open');
  return ports.open;
}

const apply = (ports: TestPorts, ops: readonly object[]) =>
  applyEdits(ports, createAgentSession(), { note: 'Checks', ops });

const NEVER_ON = 'rules.neverSwitchedOn';
const mark = (intended: unknown) => ({ op: 'patch', type: 'check', id: NEVER_ON, value: { intended } });

describe('apply_edits checks', () => {
  it("marks a check's warnings intended as the check list does, and takes the marks back", async () => {
    const ports = portsOf();
    const map = mapOf(ports);
    const written = await apply(ports, [
      { op: 'create', type: 'rule', value: { active: false, actions: [{ kind: 'winMatch', seat: 0 }] } },
    ]);
    expect(written.text).toContain(
      `hint: where the player wants a new warning as it is, mark it intended: ${JSON.stringify(mark(true))}`,
    );

    const marked = await apply(ports, [mark(true)]);
    expect(marked.text).toContain(`\n${NEVER_ON} marked intended: 1 warning\n`);
    expect(map.model.editor.intended).toEqual([{ check: NEVER_ON, target: { kind: 'id', id: 'r6' } }]);

    const unmarked = await apply(ports, [mark(false)]);
    expect(unmarked.text).toContain(`\n${NEVER_ON} unmarked: 1 warning\n`);
    expect(map.model.editor.intended).toEqual([]);
  });

  it('refuses a check that raises no warning now, naming those that do, and a value other than true or false', async () => {
    const reply = await apply(portsOf(), [mark(true), { ...mark('yes'), id: 'rules.placeOffMap' }]);
    expect(reply.text.split('\n').slice(2)).toEqual([
      'ops[0].id  unknownId  got "rules.neverSwitchedOn". Nearest: rules.placeOffMap, rules.untaggedGroup.',
      'ops[1].value.intended  invalidValue  got "yes". intended is true to mark the check\'s warnings so, false to take the marks back.',
    ]);
  });
});
