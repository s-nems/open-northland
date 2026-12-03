import { describe, expect, it } from 'vitest';
import { applyEdits } from '../../src/edits/index.js';
import { createAgentSession } from '../../src/session/index.js';
import { agentMapPort, agentPorts } from '../support/agent-map.js';
import { handPlacement, terrainModel, terrainPorts } from '../support/terrain-map.js';

const apply = (args: { readonly ops: readonly unknown[] }, ports = terrainPorts()) =>
  applyEdits(ports, createAgentSession(), { note: 'Places', ...args });

const notes = (text: string): string[] => text.split('\n').filter((line) => line.startsWith('note: '));

describe('apply_edits on places over the ground', () => {
  it('writes a point on water with a note naming the nearest node a person may stand on', async () => {
    const reply = await apply({
      ops: [{ op: 'create', type: 'point', value: { node: '20,14', label: 'Ford' } }],
    });
    expect(reply.isError).toBe(false);
    expect(notes(reply.text)).toEqual([
      'note: p3 at 20,14 is water: what a rule sends or spawns there stands elsewhere. Nearest node a person may stand on: 17,14.',
    ]);
  });

  it('notes a point moved onto a blocked node, and no point on open land', async () => {
    const moved = await apply({ ops: [{ op: 'patch', type: 'point', id: 'p1', value: { node: '10,6' } }] });
    expect(notes(moved.text)).toEqual([
      'note: p1 at 10,6 is blocked: what a rule sends or spawns there stands elsewhere. Nearest node a person may stand on: 9,5.',
    ]);
    const open = await apply({ ops: [{ op: 'create', type: 'point', value: { node: '24,8' } }] });
    expect(notes(open.text)).toEqual([]);
  });

  it('notes an area only when none of its nodes is land', async () => {
    const shore = await apply({ ops: [{ op: 'create', type: 'area', value: { node: '20,14', range: 4 } }] });
    expect(notes(shore.text)).toEqual([]);
    const sea = await apply({ ops: [{ op: 'create', type: 'area', value: { node: '20,14', range: 1 } }] });
    expect(notes(sea.text)).toEqual([
      'note: a2 (20,14 range 1) holds no land a person could stand on. Nearest node a person may stand on: 17,14.',
    ]);
  });

  it('writes without a note while the host has no ground', async () => {
    const ports = agentPorts(agentMapPort(terrainModel()), handPlacement(null));
    const reply = await apply({ ops: [{ op: 'create', type: 'point', value: { node: '20,14' } }] }, ports);
    expect(reply.isError).toBe(false);
    expect(notes(reply.text)).toEqual([]);
  });
});
