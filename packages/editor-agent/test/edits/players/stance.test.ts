import { stanceOf } from '@open-northland/editor/players';
import { describe, expect, it } from 'vitest';
import { rulesScript } from '../../../../editor/test/fixtures/rules.js';
import { applyEdits } from '../../../src/edits/index.js';
import type { MapPort } from '../../../src/ports/index.js';
import { createAgentSession } from '../../../src/session/index.js';
import { agentMapPort, agentModel, agentPorts, type TestPorts } from '../../support/agent-map.js';

const portsOf = () => agentPorts(agentMapPort(agentModel(rulesScript(), { subMaps: false })));

function mapOf(ports: TestPorts): MapPort {
  if (ports.open === null) throw new Error('test: no map is open');
  return ports.open;
}

const apply = (ports: TestPorts, ops: readonly object[]) =>
  applyEdits(ports, createAgentSession(), { note: 'Stances', ops });

describe('apply_edits stance', () => {
  it('writes a stance one way, or both ways with mutual, and prints the pair after the write', async () => {
    const ports = portsOf();
    const map = mapOf(ports);
    const one = await apply(ports, [{ op: 'patch', type: 'stance', id: '2->0', value: { stance: 'enemy' } }]);
    expect(one.text).toContain('stance 2->0 enemy, 0->2 neutral');
    expect(stanceOf(map.model.main.script, 0, 2)).toBe('neutral');

    const both = await apply(ports, [
      { op: 'patch', type: 'stance', id: '1->0', value: { stance: 'friend', mutual: true } },
    ]);
    expect(both.text).toContain('stance 1<->0 friend');
    expect(stanceOf(map.model.main.script, 0, 1)).toBe('friend');
    expect(stanceOf(map.model.main.script, 1, 0)).toBe('friend');
  });

  it('records no undo step for a stance the pair holds already, a missing row reading neutral', async () => {
    const ports = portsOf();
    const map = mapOf(ports);
    const state = map.history.state;

    const reply = await apply(ports, [
      { op: 'patch', type: 'stance', id: '2->0', value: { stance: 'neutral', mutual: true } },
    ]);

    expect(reply.text).toContain('nothing changed, so no undo step was recorded');
    expect(map.history.state).toBe(state);
  });

  it('refuses a seat the scope does not list and a stance the format lacks', async () => {
    const reply = await apply(portsOf(), [
      { op: 'patch', type: 'stance', id: '2->5', value: { stance: 'enemy' } },
      { op: 'patch', type: 'stance', id: '2->1', value: { stance: 'war' } },
    ]);
    expect(reply.isError).toBe(true);
    expect(reply.text.split('\n').slice(2)).toEqual([
      'ops[0].id  unknownSeat  got "2->5". It takes "from->to", two seats of the scope: "2->0" is the stance of seat 2 toward seat 0; this scope has the seats 0 (viking), 1 (viking), 2 (frank).',
      'ops[1].value.stance  invalidValue  got "war". stance takes "friend", "neutral", "enemy".',
    ]);
  });
});
