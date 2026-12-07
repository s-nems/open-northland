import { describe, expect, it } from 'vitest';
import { applyEdits } from '../../../src/edits/index.js';
import { settingEtag } from '../../../src/players/index.js';
import type { MapPort } from '../../../src/ports/index.js';
import { createAgentSession } from '../../../src/session/index.js';
import { agentMapPort, agentModel, agentPorts, type TestPorts } from '../../support/agent-map.js';

function mapOf(ports: TestPorts): MapPort {
  if (ports.open === null) throw new Error('test: no map is open');
  return ports.open;
}

const apply = (ports: TestPorts, ops: readonly object[], scope = 'main') =>
  applyEdits(ports, createAgentSession(), { note: 'Mode', scope, ops });

const NONE = settingEtag(undefined);
const MODE = { of: 'base_map', title: { pol: 'Zima' } };

describe('apply_edits mode', () => {
  it('sets the main map a mode, patches it and takes it out, its id left out', async () => {
    const ports = agentPorts(agentMapPort(agentModel()));
    const { model } = mapOf(ports);
    const set = await apply(ports, [{ op: 'replace', type: 'mode', if_match: NONE, value: MODE }]);
    expect(set.isError).toBe(false);
    expect(model.meta.listing.mode).toEqual(MODE);
    await apply(ports, [{ op: 'patch', type: 'mode', value: { of: 'other_map' } }]);
    expect(model.meta.listing.mode).toEqual({ ...MODE, of: 'other_map' });
    await apply(ports, [{ op: 'delete', type: 'mode' }]);
    expect(model.meta.listing.mode).toBeUndefined();
  });

  it('records no undo step for a replace that leaves the mode as it is', async () => {
    const ports = agentPorts(agentMapPort(agentModel()));
    const map = mapOf(ports);
    await apply(ports, [{ op: 'replace', type: 'mode', if_match: NONE, value: MODE }]);
    const state = map.history.state;
    const held = map.model.meta.listing.mode;
    const again = await apply(ports, [
      { op: 'replace', type: 'mode', if_match: settingEtag(held), value: held ?? {} },
    ]);
    expect(again.text).toContain('nothing changed, so no undo step was recorded');
    expect(map.history.state).toBe(state);
  });

  it('refuses a mode of the map itself, and one written in a sub-map', async () => {
    const ports = agentPorts(agentMapPort(agentModel()));
    const own = mapOf(ports).model.meta.header.map;
    const itself = await apply(ports, [
      { op: 'replace', type: 'mode', if_match: NONE, value: { ...MODE, of: own } },
    ]);
    expect(itself.text).toContain(`ops[0].value.of  invalidValue  got "${own}", this map itself.`);
    const sub = await apply(ports, [{ op: 'replace', type: 'mode', if_match: NONE, value: MODE }], 's1');
    expect(sub.text).toContain('mainScopeOnly');
  });
});
