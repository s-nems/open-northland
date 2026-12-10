import { ScriptDocument } from '@open-northland/map-format';
import { describe, expect, it } from 'vitest';
import { rulesScript } from '../../../editor/test/fixtures/rules.js';
import { applyEdits } from '../../src/edits/index.js';
import type { MapPort } from '../../src/ports/index.js';
import { createAgentSession } from '../../src/session/index.js';
import { agentMapPort, agentModel, agentPorts, type TestPorts } from '../support/agent-map.js';

const portsOf = (): TestPorts => agentPorts(agentMapPort(agentModel(rulesScript(), { subMaps: false })));

function mapOf(ports: TestPorts): MapPort {
  if (ports.open === null) throw new Error('test: no map is open');
  return ports.open;
}

const apply = (ports: TestPorts, ops: readonly unknown[]) =>
  applyEdits(ports, createAgentSession(), { note: 'Groups', ops });

const groupOfUnit = (ports: TestPorts, id: string): string | undefined => {
  const unit = mapOf(ports).model.main.script.units.find((each) => each.id === id);
  return unit !== undefined && 'group' in unit ? unit.group : undefined;
};

describe('a group with members', () => {
  it('takes placed units in on create, as their group patch does, in one undo step', async () => {
    const ports = portsOf();
    const reply = await apply(ports, [
      {
        op: 'create',
        type: 'group',
        as: '$guard',
        value: { kind: 'people', label: 'Guard', members: ['u3'] },
      },
    ]);
    expect(reply.isError, reply.text).toBe(false);
    const made = mapOf(ports).model.main.script.groups.find((group) => group.label === 'Guard');
    expect(made).toBeDefined();
    expect(groupOfUnit(ports, 'u3')).toBe(made?.id);
    expect(reply.text).toContain(`group none -> ${made?.id}`);
  });

  it('sets the whole membership on patch: the units it lists join, the ones it leaves out leave', async () => {
    const ports = portsOf();
    const reply = await apply(ports, [
      { op: 'patch', type: 'group', id: 'gp200', value: { members: ['u3'] } },
    ]);
    expect(reply.isError, reply.text).toBe(false);
    expect(groupOfUnit(ports, 'u3')).toBe('gp200');
    expect(groupOfUnit(ports, 'u1')).toBeUndefined();
    expect(reply.text).toContain('group gp200 -> none');
    expect(reply.text).toContain('group none -> gp200');
    expect(reply.text).not.toContain('has no members left');
  });

  it('says once that a group stands empty when a patch and a delete take its members', async () => {
    const ports = portsOf();
    const joined = await apply(ports, [{ op: 'patch', type: 'unit', id: 'u3', value: { group: 'gp200' } }]);
    expect(joined.isError, joined.text).toBe(false);
    const reply = await apply(ports, [
      { op: 'patch', type: 'unit', id: 'u1', value: { group: null } },
      { op: 'delete', type: 'unit', id: 'u3', uses: 'leave_empty' },
    ]);
    expect(reply.isError, reply.text).toBe(false);
    expect(reply.text.match(/has no members left/g)).toHaveLength(1);
    expect(reply.text).not.toContain('likewise');
  });

  it('keeps a unit another op of the batch puts into the group, and says the group is empty only when it is', async () => {
    const ports = portsOf();
    const reply = await apply(ports, [
      { op: 'patch', type: 'unit', id: 'u3', value: { group: 'gp200' } },
      { op: 'patch', type: 'group', id: 'gp200', value: { members: [] } },
    ]);
    expect(reply.isError, reply.text).toBe(false);
    expect(groupOfUnit(ports, 'u3')).toBe('gp200');
    expect(groupOfUnit(ports, 'u1')).toBeUndefined();
    expect(reply.text).not.toContain('has no members left');
  });

  it('refuses a member the map lacks, one of another kind, and a unit another op of the batch regroups', async () => {
    const ports = portsOf();
    const before = mapOf(ports).model.main.script;
    const reply = await apply(ports, [
      { op: 'patch', type: 'unit', id: 'u3', value: { group: 'gp200' } },
      { op: 'create', type: 'group', value: { kind: 'people', members: ['u9', 'u2', 'u3'] } },
    ]);
    expect(reply.isError).toBe(true);
    expect(reply.text).toContain('ops[1].value.members[0]  unknownId  got "u9".');
    expect(reply.text).toContain(
      'ops[1].value.members[1]  wrongKind  got "u2", a building, which joins a buildings group; a people group takes people.',
    );
    expect(reply.text).toContain(
      'ops[1].value.members[2]  invalidValue  got "u3" again: another op of this batch writes its group too.',
    );
    expect(mapOf(ports).model.main.script).toBe(before);
  });

  it('numbers each kind apart by its prefix, a people group apart from every vehicles group too', async () => {
    const ports = portsOf();
    const create = (kind: string, as: string) => ({ op: 'create', type: 'group', as, value: { kind } });
    const reply = await apply(ports, [
      create('people', '$men'),
      create('vehicles', '$ship'),
      create('buildings', '$camp'),
      create('animals', '$herd'),
    ]);
    expect(reply.isError, reply.text).toBe(false);
    expect(reply.text).toContain('names: $men=gp201, $ship=gv202, $camp=gb301, $herd=ga1');
    expect(mapOf(ports).model.main.script.groups.map((group) => group.id)).toEqual([
      'gp200',
      'gb300',
      'gp201',
      'gv202',
      'gb301',
      'ga1',
    ]);
    const numbered = await apply(ports, [
      { op: 'create', type: 'group', value: { kind: 'people', number: 7 } },
    ]);
    expect(numbered.text).toContain(
      'ops[0].value.number  serverAssigned  got key "number". The server assigns a group\'s number, the number its new id carries; the answer prints the id.',
    );
  });

  it('never numbers a new group as the keep number', async () => {
    const script = rulesScript();
    const ports = agentPorts(
      agentMapPort(
        agentModel(
          ScriptDocument.parse({ ...script, groups: [...script.groups, { id: 'gp12344', kind: 'people' }] }),
          { subMaps: false },
        ),
      ),
    );
    const create = (kind: string, as: string) => ({ op: 'create', type: 'group', as, value: { kind } });
    const reply = await apply(ports, [
      create('people', '$a'),
      create('vehicles', '$b'),
      create('people', '$c'),
    ]);
    expect(reply.isError, reply.text).toBe(false);
    expect(reply.text).toContain('names: $a=gp12346, $b=gv12347, $c=gp12348');
  });
});
