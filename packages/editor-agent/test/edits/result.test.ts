import { MAX_LABEL_CHARS, TextsDocument } from '@open-northland/map-format';
import { describe, expect, it } from 'vitest';
import { rulesScript } from '../../../editor/test/fixtures/rules.js';
import { DEFAULT_RESPONSE_CHARS } from '../../src/budget/index.js';
import { applyEdits } from '../../src/edits/index.js';
import { createAgentSession } from '../../src/session/index.js';
import { agentMapPort, agentModel, agentPorts, type TestPorts } from '../support/agent-map.js';

/** The fixture map, its texts written in Polish and English. */
function bilingualPorts(): TestPorts {
  const model = agentModel(rulesScript(), { subMaps: false });
  const texts = TextsDocument.parse({ ...model.main.texts, texts: { t1: { pol: 'Witaj', eng: 'Hello' } } });
  model.setDocument(null, 'texts', texts, ['texts']);
  return agentPorts(agentMapPort(model));
}

const apply = (ports: TestPorts, ops: readonly object[]) =>
  applyEdits(ports, createAgentSession(), { note: 'Write', ops });

/** A create of a rule labelled `label` with `actions` switch lines. */
const ruleCreate = (label: string, actions: number) => ({
  op: 'create',
  type: 'rule',
  value: { label, actions: Array.from({ length: actions }, () => ({ kind: 'switchOnRule', rule: 'r2' })) },
});

describe('the answer of a write', () => {
  it('puts the undo step and the names first and lists what passes the budget by id, never asking to resend', async () => {
    const count = 120;
    const ops = Array.from({ length: count }, (_, at) => ({
      ...ruleCreate(`${at} ${'x'.repeat(MAX_LABEL_CHARS)}`.slice(0, MAX_LABEL_CHARS), 10),
      as: `$r${at}`,
    }));
    const reply = await apply(bilingualPorts(), ops);
    const [, head, names] = reply.text.split('\n');
    expect(head).toBe(`Applied ${count} ops as one undo step: Write`);
    expect(names).toMatch(/^names: \$r0=r6, .*\$r119=r125$/);
    expect(reply.text).toMatch(
      /\n\d+ more written, each with its etag \(read_script or find_things ids reads them\): r\d+ [0-9a-f]{12}, /,
    );
    expect(reply.text.length).toBeLessThan(DEFAULT_RESPONSE_CHARS);
    expect(reply.text).not.toContain('narrow');
  });
});
