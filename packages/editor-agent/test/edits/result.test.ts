import { MAX_LABEL_CHARS, TextsDocument } from '@open-northland/map-format';
import { describe, expect, it } from 'vitest';
import { rulesScript } from '../../../editor/test/fixtures/rules.js';
import { DEFAULT_RESPONSE_CHARS } from '../../src/budget/index.js';
import { applyEdits, MAX_SUMMARIES } from '../../src/edits/index.js';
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
  it('reports a check finding about a language whose count the written texts changed', async () => {
    const info = (pol: string) => ({ kind: 'showInfoText', seat: 0, infoLine: 0, text: { pol } });
    const reply = await apply(bilingualPorts(), [
      { op: 'create', type: 'rule', value: { actions: [info('Jeden'), info('Dwa')] } },
    ]);
    expect(reply.text).toContain(
      'checks after the write: 1 changed\n~ texts.missingTranslations: check.problems.texts.missingTranslations {"count":3,"language":"eng","fallback":"pol"}',
    );
  });

  it('answers forty new rules in one call with each of them', async () => {
    const ops = Array.from({ length: MAX_SUMMARIES }, (_, at) => ruleCreate(`Rule ${at}`, 1));
    const reply = await apply(bilingualPorts(), ops);
    expect(reply.isError).toBe(false);
    expect(reply.text.split('\n')[1]).toBe(`Applied ${MAX_SUMMARIES} ops as one undo step: Write`);
    expect(reply.text).toContain('"Rule 39"');
    expect(reply.text).not.toContain('more written');
    expect(reply.text.length).toBeLessThan(DEFAULT_RESPONSE_CHARS);
  });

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

  it('names the fields of a line that changed in place, and a new rule identical to a stored one', async () => {
    const ports = bilingualPorts();
    const reply = await apply(ports, [
      {
        op: 'set_fields',
        id: 'r2',
        list: 'actions',
        index: 1,
        expect: { kind: 'setSignal' },
        set: { raised: false },
      },
      {
        op: 'create',
        type: 'rule',
        value: {
          conditions: [{ kind: 'seatDefeated', seat: 2 }],
          actions: [
            { kind: 'sendGroup', group: 'gp200', destination: 'p1' },
            { kind: 'switchOffRule', rule: 'r2' },
          ],
        },
      },
    ]);
    expect(reply.text).toMatch(/\nr2 actions\[1\] setSignal raised true -> false \| etag [0-9a-f]{12}\n/);
    expect(reply.text).not.toContain('identical to r3');
    const twin = await apply(ports, [
      {
        op: 'create',
        type: 'rule',
        value: {
          label: 'Copy',
          actions: [{ kind: 'winMatch', seat: 0 }],
          conditions: [{ kind: 'ruleLastHeld', rule: 'r3' }],
        },
      },
    ]);
    expect(twin.text).toContain(
      'note: r7 is identical to r4. If this was a retry, delete one; send request_id with writes to make retries safe.',
    );
  });
});
