import { MAX_LIST_ENTRIES } from '@open-northland/map-format';
import { describe, expect, it } from 'vitest';
import { rulesScript } from '../../../editor/test/fixtures/rules.js';
import { applyEdits } from '../../src/edits/index.js';
import type { MapPort } from '../../src/ports/index.js';
import { createAgentSession } from '../../src/session/index.js';
import { agentMapPort, agentModel, agentPorts, type TestPorts } from '../support/agent-map.js';

const portsOf = () => agentPorts(agentMapPort(agentModel(undefined, { subMaps: false })));

function mapOf(ports: TestPorts): MapPort {
  if (ports.open === null) throw new Error('test: no map is open');
  return ports.open;
}

const apply = (ports: TestPorts, ...ops: readonly object[]) =>
  applyEdits(ports, createAgentSession(), { note: 'Folders', ops });

describe('folder ops', () => {
  it('refuses a folder past the most a script holds as a full list', async () => {
    const script = rulesScript();
    const room = MAX_LIST_ENTRIES - script.folders.length;
    const filler = Array.from({ length: room - 1 }, (_, at) => ({
      id: `f${script.folders.length + at + 1}` as const,
      rules: [],
    }));
    const ports = agentPorts(
      agentMapPort(agentModel({ ...script, folders: [...script.folders, ...filler] }, { subMaps: false })),
    );

    const reply = await apply(
      ports,
      { op: 'create', type: 'folder', value: { label: 'Last' } },
      { op: 'create', type: 'folder', value: { label: 'Past' } },
    );

    expect(reply.text.split('\n').slice(1)).toEqual([
      'Nothing was applied. 1 problem in 2 ops.',
      `ops[1]  listFull  The scope holds ${MAX_LIST_ENTRIES} folders, as many as it takes.`,
    ]);
  });

  it('deletes a folder, its rules joining the folder before it', async () => {
    const ports = portsOf();
    const map = mapOf(ports);

    const reply = await apply(ports, { op: 'delete', type: 'folder', id: 'f2' });

    expect(reply.text).toContain("note: f2's 2 rules joined f1.");
    expect(
      map.model.main.script.folders.map((folder) => [folder.id, folder.rules.map((rule) => rule.id)]),
    ).toEqual([['f1', ['r1', 'r2', 'r3', 'r4', 'r5']]]);
  });

  it('refuses a batch that leaves the scope without a folder', async () => {
    const reply = await apply(
      portsOf(),
      { op: 'delete', type: 'folder', id: 'f1' },
      { op: 'delete', type: 'folder', id: 'f2' },
    );

    expect(reply.text).toContain('ops[0].id  lastFolder  Deleting f1 would leave the scope without a folder');
  });

  it('renames a folder and clears its label with null', async () => {
    const ports = portsOf();
    const map = mapOf(ports);

    await apply(ports, { op: 'patch', type: 'folder', id: 'f1', value: { label: 'Opening' } });
    expect(map.model.main.script.folders[0]?.label).toBe('Opening');
    await apply(ports, { op: 'patch', type: 'folder', id: 'f1', value: { label: null } });
    expect(map.model.main.script.folders[0]).not.toHaveProperty('label');
  });
});
