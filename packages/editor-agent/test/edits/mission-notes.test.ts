import { describe, expect, it } from 'vitest';
import { rulesScript } from '../../../editor/test/fixtures/rules.js';
import { applyEdits } from '../../src/edits/index.js';
import { endingEtag } from '../../src/players/index.js';
import type { MapPort } from '../../src/ports/index.js';
import { createAgentSession } from '../../src/session/index.js';
import { agentMapPort, agentModel, agentPorts, type TestPorts } from '../support/agent-map.js';
import { terrainPorts } from '../support/terrain-map.js';

const portsOf = () => agentPorts(agentMapPort(agentModel(rulesScript(), { subMaps: false })));

function mapOf(ports: TestPorts): MapPort {
  if (ports.open === null) throw new Error('test: no map is open');
  return ports.open;
}

const notesOf = async (ports: TestPorts, ops: readonly object[]) => {
  const reply = await applyEdits(ports, createAgentSession(), { note: 'Mission', ops });
  expect(reply.isError, reply.text).toBe(false);
  return reply.text.split('\n').filter((line) => line.startsWith('note: '));
};

const rule = (value: object) => ({ op: 'create', type: 'rule', value });

describe('apply_edits notes on a mission that cannot work', () => {
  it('notes a wait for the buildings of a group no building of which stands at the start', async () => {
    const notes = await notesOf(portsOf(), [
      { op: 'create', type: 'group', as: '$walls', value: { kind: 'buildings' } },
      rule({
        conditions: [{ kind: 'groupGone', group: '$walls' }],
        actions: [{ kind: 'winMatch', seat: 0 }],
      }),
    ]);
    expect(notes).toContainEqual(
      expect.stringMatching(/^note: r6 waits for the buildings of gb\d+ to be gone, but no building/u),
    );
  });

  it("notes a loss a new rule declares beside the editor's ending, and keeps the rule out of the ending's folder", async () => {
    const ports = portsOf();
    const map = mapOf(ports);
    const etag = endingEtag({ editor: map.model.editor, script: map.model.main.script });
    await notesOf(ports, [
      { op: 'replace', type: 'ending', if_match: etag, value: { choice: 'soldiers', amount: 40 } },
    ]);
    const notes = await notesOf(ports, [rule({ actions: [{ kind: 'loseMatch', seat: 0 }] })]);
    expect(notes).toEqual([
      'note: r7: A win (winMatch) or a loss (loseMatch) is still declared in 2 other played rules beside the ending "soldiers", which decides the match too; the ending leaves them as they are.',
    ]);
    const folder = map.model.main.script.folders.find((each) => each.id === map.model.editor.ending.folder);
    expect(folder?.rules.map((each) => each.id)).not.toContain('r7');
  });

  it('notes a spawn for a seat whose player the lobby chooses', async () => {
    const ports = portsOf();
    const { model } = mapOf(ports);
    const lobby = {
      offers: [{ seat: 0, allowed: ['human' as const, 'computer' as const, 'none' as const] }],
    };
    model.setDocument(null, 'script', { ...model.main.script, lobby }, ['seats']);
    const notes = await notesOf(ports, [
      rule({
        actions: [{ kind: 'spawnPeople', seat: 0, figure: { profession: 'carrier' }, point: 'p1', count: 3 }],
      }),
    ]);
    expect(notes).toContain(
      'note: r6 spawns for seat 0, whose player the lobby chooses: a person, the computer, or nobody where the room leaves it out. A seat nobody plays receives nothing from a rule.',
    );
  });

  it('notes people sent by a seat that holds nobody as enemy and that nothing turns hostile', async () => {
    const notes = await notesOf(portsOf(), [
      rule({ actions: [{ kind: 'sendGroup', group: 'gp200', destination: 'p1' }] }),
    ]);
    expect(notes).toMatchInlineSnapshot(`
      [
        "note: r6 sends gp200 (people of seat 0) to p1, but no stance, plan task or rule makes seat 0 an enemy of any seat. On the march people fight only seats their own seat holds as enemy, so gp200 attacks nobody there. Make one an enemy with {"op":"patch","type":"stance","id":"0->1","value":{"stance":"enemy"}} or a setStance line, if they should fight.",
      ]
    `);
    const along = await notesOf(portsOf(), [
      { op: 'create', type: 'route', as: '$road', value: { nodes: ['1,1', '4,2'] } },
      rule({ actions: [{ kind: 'sendGroup', group: 'gp200', destination: '$road' }] }),
    ]);
    expect(along).toContainEqual(
      expect.stringMatching(/^note: r6 sends gp200 \(people of seat 0\) along rt\d+, but no stance/u),
    );
    const peaceful = await notesOf(portsOf(), [
      rule({ actions: [{ kind: 'sendGroup', group: 'gp200', destination: 'p1', peaceful: true }] }),
    ]);
    expect(peaceful).toEqual([]);
  });

  it('notes a spawn point a unit of the same batch stands on', async () => {
    const notes = await notesOf(terrainPorts(), [
      { op: 'create', type: 'point', as: '$gate', value: { node: '6,10' } },
      { op: 'create', type: 'unit', value: { kind: 'person', seat: 0, job: 'carrier', at: '6,10' } },
      rule({
        actions: [
          { kind: 'spawnPeople', seat: 0, figure: { profession: 'carrier' }, point: '$gate', count: 1 },
        ],
      }),
    ]);
    expect(notes).toMatchInlineSnapshot(`
      [
        "note: point p3 at 6,10, where r1 spawns, is taken by u5 (person at 6,10), which this batch places: what spawns there lands on it. find_spots with "avoid": [{"near": "6,10"}] gives a free node.",
      ]
    `);
  });
});
