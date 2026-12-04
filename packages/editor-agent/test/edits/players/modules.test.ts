import { describe, expect, it } from 'vitest';
import { rulesScript } from '../../../../editor/test/fixtures/rules.js';
import { applyEdits } from '../../../src/edits/index.js';
import { settingEtag } from '../../../src/players/index.js';
import type { MapPort } from '../../../src/ports/index.js';
import { createAgentSession } from '../../../src/session/index.js';
import { agentMapPort, agentModel, agentPorts, type TestPorts } from '../../support/agent-map.js';

/** The fixture's ports, with a good to hand out; the fixture's pack lists none. */
function portsOf(): TestPorts {
  const ports = agentPorts(agentMapPort(agentModel(rulesScript(), { subMaps: false })));
  return { ...ports, content: { ...ports.content, names: { ...ports.content.names, goods: ['sword'] } } };
}

function mapOf(ports: TestPorts): MapPort {
  if (ports.open === null) throw new Error('test: no map is open');
  return ports.open;
}

const apply = (ports: TestPorts, ops: readonly object[]) =>
  applyEdits(ports, createAgentSession(), { note: 'Modules', ops });

const OFF = settingEtag(undefined);

describe('apply_edits module', () => {
  it('switches a gear schedule on with its defaults filled, then off, through the editor', async () => {
    const ports = portsOf();
    const map = mapOf(ports);
    const gear = { seats: [1], steps: [{ atSeconds: 600, grants: [{ goods: ['sword'] }] }] };
    const on = await apply(ports, [
      { op: 'replace', type: 'module', id: 'gearSchedule', if_match: OFF, value: gear },
    ]);
    expect(on.isError).toBe(false);
    expect(map.model.main.script.modules.gearSchedule).toEqual({
      seats: [1],
      steps: [{ atSeconds: 600, grants: [{ goods: ['sword'], chancePct: 100, extraChancePct: 0 }] }],
    });
    await apply(ports, [{ op: 'delete', type: 'module', id: 'gearSchedule' }]);
    expect(map.model.main.script.modules.gearSchedule).toBeUndefined();
  });

  it('records no undo step for a replace or patch that leaves the module as it is', async () => {
    const ports = portsOf();
    const map = mapOf(ports);
    const gear = { seats: [1], steps: [{ atSeconds: 600, grants: [{ goods: ['sword'] }] }] };
    await apply(ports, [{ op: 'replace', type: 'module', id: 'gearSchedule', if_match: OFF, value: gear }]);
    const state = map.history.state;
    const held = map.model.main.script.modules.gearSchedule;

    const replaced = await apply(ports, [
      { op: 'replace', type: 'module', id: 'gearSchedule', if_match: settingEtag(held), value: held ?? {} },
    ]);
    const patched = await apply(ports, [
      { op: 'patch', type: 'module', id: 'gearSchedule', value: { seats: [1] } },
    ]);

    for (const reply of [replaced, patched])
      expect(reply.text).toContain('nothing changed, so no undo step was recorded');
    expect(map.history.state).toBe(state);
  });

  it('refuses the siege by name, a seat the scope lacks and a good the pack lacks', async () => {
    const reply = await apply(portsOf(), [
      { op: 'delete', type: 'module', id: 'siege' },
      {
        op: 'replace',
        type: 'module',
        id: 'gearSchedule',
        if_match: OFF,
        value: { seats: [6], steps: [{ atSeconds: 60, grants: [{ goods: ['swordz'] }] }] },
      },
    ]);
    expect(reply.text).toContain(
      "ops[0].id  outOfScope  The siege is a converted original's module; read_players shows it, apply_edits does not write it.",
    );
    expect(reply.text).toContain('ops[1].value.seats[0]  unknownSeat  got 6.');
    expect(reply.text).toContain(
      'ops[1].value.steps[0].grants[0].goods[0]  contentNames.missing  got "swordz".',
    );
  });
});
