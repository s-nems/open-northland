import { describe, expect, it } from 'vitest';
import { rulesScript } from '../../../../editor/test/fixtures/rules.js';
import { applyEdits } from '../../../src/edits/index.js';
import { settingEtag } from '../../../src/players/index.js';
import type { MapPort } from '../../../src/ports/index.js';
import { createAgentSession } from '../../../src/session/index.js';
import { agentMapPort, agentModel, agentPorts, type TestPorts } from '../../support/agent-map.js';

const portsOf = () => agentPorts(agentMapPort(agentModel(rulesScript(), { subMaps: false })));

function mapOf(ports: TestPorts): MapPort {
  if (ports.open === null) throw new Error('test: no map is open');
  return ports.open;
}

const apply = (ports: TestPorts, ops: readonly object[]) =>
  applyEdits(ports, createAgentSession(), { note: 'Start', ops });

describe('apply_edits start', () => {
  it('replaces a list of the start whole, checking its seats and content names', async () => {
    const ports = portsOf();
    const map = mapOf(ports);
    const etag = settingEtag(map.model.main.script.start.bans);
    const ban = { seat: 1, kind: 'profession', profession: 'carrier' };
    const written = await apply(ports, [
      { op: 'replace', type: 'start', id: 'bans', if_match: etag, value: { rows: [ban] } },
    ]);
    expect(written.isError, written.text).toBe(false);
    expect(map.model.main.script.start.bans).toEqual([ban]);

    const refused = await apply(ports, [
      {
        op: 'replace',
        type: 'start',
        id: 'bans',
        if_match: settingEtag(map.model.main.script.start.bans),
        value: { rows: [{ ...ban, seat: 9, profession: 'carier' }] },
      },
    ]);
    expect(refused.text).toContain('ops[0].value.rows[0].seat  unknownSeat  got 9.');
    expect(refused.text).toContain('ops[0].value.rows[0].profession  contentNames.missing  got "carier".');
  });
});
