import { describe, expect, it } from 'vitest';
import { applyEdits } from '../../src/edits/index.js';
import { createAgentSession } from '../../src/session/index.js';
import { agentMapPort, agentModel, agentPorts } from '../support/agent-map.js';

const apply = (subMaps: boolean, scope: string | undefined, ops: readonly object[]) =>
  applyEdits(agentPorts(agentMapPort(agentModel(undefined, { subMaps }))), createAgentSession(), {
    note: 'Scopes',
    ...(scope === undefined ? {} : { scope }),
    ops,
  });

const winLine = { op: 'add_lines', id: 'r1', actions: [{ kind: 'winMatch', seat: 0 }] };

describe('ids of another scope', () => {
  it('refuses a scope the map lacks, listing its scopes or saying ids are bare', async () => {
    const alone = await apply(false, undefined, [{ ...winLine, id: 's1:r1' }]);
    const unknown = await apply(true, 'main', [{ ...winLine, id: 's9:r1' }]);

    expect(alone.text).toContain(
      'ops[0].id  unknownScope  got "s1:r1". This map has no sub-maps: write ids bare, "r1".',
    );
    expect(unknown.text).toContain(
      'ops[0].id  unknownScope  got "s9:r1"; the map has no scope "s9". Scopes: "main", "s1".',
    );
  });

  it('sends an op on another scope to a call on it, and says a field names its own scope only', async () => {
    const target = await apply(true, 's1', [{ ...winLine, id: 'main:r1' }]);
    const field = await apply(true, 's1', [
      { op: 'create', type: 'rule', value: { actions: [{ kind: 'switchOnRule', rule: 'main:r2' }] } },
    ]);

    expect(target.text).toContain(
      'ops[0].id  otherScope  main:r1 belongs to scope "main", and this call writes "s1". Send its ops in a call with scope "main".',
    );
    expect(field.text).toContain(
      'ops[0].value.actions[0].rule  otherScope  main:r2 is an id of scope "main"; an op names ids of its own scope ("s1") only. Each scope\'s rules run on their own map: a rule reaches a sub-map only by a travelToMap action, and the map that started it by returnToMainMap.',
    );
  });
});
