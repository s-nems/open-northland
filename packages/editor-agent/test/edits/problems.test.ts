import { describe, expect, it } from 'vitest';
import { applyEdits } from '../../src/edits/index.js';
import { problem, refusalText } from '../../src/edits/problems.js';
import { createAgentSession } from '../../src/session/index.js';
import { agentMapPort, agentModel, agentPorts } from '../support/agent-map.js';

describe('a refusal', () => {
  it('folds alike rows after the first two, keeping the count and the paths', async () => {
    const ports = agentPorts(agentMapPort(agentModel(undefined, { subMaps: false })));
    const count = 12;
    const ops = Array.from({ length: count }, () => ({
      op: 'set_fields',
      id: 'r2',
      list: 'actions',
      index: 0,
      expect: { kind: 'openTribute', text: 't9' },
      set: { from: 1 },
    }));
    const reply = await applyEdits(ports, createAgentSession(), { note: 'Prices', ops });
    expect(reply.text.split('\n').slice(1)).toEqual([
      `Nothing was applied. ${count} problems in ${count} ops.`,
      'ops[0].expect  lineMismatch  actions[0] of r2 is {"kind":"openTribute","tribute":"tr1","from":0,"to":1,"text":"t1"}, not the line expect describes.',
      'ops[1].expect  lineMismatch  actions[0] of r2 is {"kind":"openTribute","tribute":"tr1","from":0,"to":1,"text":"t1"}, not the line expect describes.',
      `... and ${count - 2} more with the same problem at ops[2..${count - 1}].expect`,
      'Read search_catalogue concept "lineOps" (lineMismatch).',
    ]);
  });

  it('prints every row of a shape that only three problems share, and lists scattered paths', () => {
    const three = [0, 1, 2].map((at) => problem(['ops', at, 'value'], 'missingField', 'value is needed.'));
    expect(refusalText(three, 3).split('\n')).toHaveLength(1 + three.length + 1);

    const scattered = [0, 2, 3, 4, 7, 9].map((at) =>
      problem(['ops', at, 'value', 'label'], 'tooLong', `got ${300 + at} characters.`),
    );
    expect(refusalText(scattered, 10).split('\n').at(-1)).toBe(
      '... and 4 more with the same problem at ops[3..4, 7, 9].value.label',
    );
  });
});
