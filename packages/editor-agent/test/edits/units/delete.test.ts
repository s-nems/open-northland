import { describe, expect, it } from 'vitest';
import { applyEdits } from '../../../src/edits/index.js';
import { createAgentSession } from '../../../src/session/index.js';
import type { TestPorts } from '../../support/agent-map.js';
import { terrainPorts } from '../../support/terrain-map.js';

const apply = (ports: TestPorts, ops: readonly unknown[]) =>
  applyEdits(ports, createAgentSession(), { note: 'Units', ops });

const remove = (id: string, uses?: string) => ({
  op: 'delete',
  type: 'unit',
  id,
  ...(uses === undefined ? {} : { uses }),
});

/** The rows of an answer after its header and summary line, up to the check delta. */
function body(text: string): string[] {
  const rows = text.split('\n').slice(2);
  const checks = rows.findIndex((line) => line.startsWith('checks'));
  return checks < 0 ? rows : rows.slice(0, checks);
}

/** The terrain map with carrier u2 alone in people group gp1, which rule r1 names. */
async function guardedPorts(): Promise<TestPorts> {
  const ports = terrainPorts();
  const setup = await apply(ports, [
    { op: 'create', type: 'group', as: '$guard', value: { kind: 'people' } },
    { op: 'patch', type: 'unit', id: 'u2', value: { group: '$guard' } },
    {
      op: 'create',
      type: 'rule',
      value: { conditions: [{ kind: 'groupInArea', group: '$guard', area: 'a1' }] },
    },
  ]);
  if (setup.isError) throw new Error(setup.text);
  return ports;
}

describe('apply_edits deleting units', () => {
  it("refuses a group's last member while a rule names the group, and leaves the group empty on consent", async () => {
    const ports = await guardedPorts();
    const refused = await apply(ports, [remove('u2')]);
    expect(body(refused.text)).toMatchInlineSnapshot(`
      [
        "ops[0].id  inUse  u2 is the last member of gp1, which r1 (groupInArea) name; without it they find nobody. Write "uses": "leave_empty" to delete it and keep gp1 empty, or keep u2.",
      ]
    `);
    const left = await apply(ports, [remove('u2', 'leave_empty')]);
    expect(body(left.text)).toMatchInlineSnapshot(`
      [
        "u2 deleted",
        "note: gp1 has no members left.",
      ]
    `);
    expect(ports.open?.model.main.script.groups.map((group) => group.id)).toEqual(['gp1']);
  });

  it('takes a member that leaves others in the group, and a unit of no group, without asking', async () => {
    const ports = await guardedPorts();
    const reply = await apply(ports, [
      {
        op: 'create',
        type: 'unit',
        value: { kind: 'person', seat: 0, job: 'carrier', at: '6,10', group: 'gp1' },
      },
      remove('u2'),
      remove('u3'),
    ]);
    expect(body(reply.text)).toMatchInlineSnapshot(`
      [
        "u5 carrier of seat 0 at 6,10 group gp1 | new",
        "u2 deleted",
        "u3 deleted",
      ]
    `);
  });

  it("refuses a seat's last headquarters unless the batch builds another or consents", async () => {
    const ports = terrainPorts();
    const refused = await apply(ports, [remove('u1')]);
    expect(body(refused.text)).toMatchInlineSnapshot(`
      [
        "ops[0].id  inUse  u1 is the last headquarters of seat 0, its start; without one the seat starts with the units it owns. Create its new headquarters in this batch, or write "uses": "leave_empty" to delete it all the same.",
      ]
    `);
    const rebuilt = await apply(ports, [
      remove('u1'),
      {
        op: 'create',
        type: 'unit',
        value: { kind: 'building', seat: 0, building: 'headquarters', at: '8,14' },
      },
    ]);
    expect(body(rebuilt.text)).toMatchInlineSnapshot(`
      [
        "u5 headquarters of set viking of seat 0 at 8,14 | new",
        "u1 deleted",
      ]
    `);
  });

  it('refuses a use of "uses" its type does not take', async () => {
    const ports = terrainPorts();
    const reply = await apply(ports, [
      remove('u3', 'remove_lines'),
      { op: 'delete', type: 'point', id: 'p1', uses: 'leave_empty' },
    ]);
    expect(body(reply.text)).toMatchInlineSnapshot(`
      [
        "ops[0].uses  invalidValue  got "remove_lines". A unit's delete takes "uses": "leave_empty".",
        "ops[1].uses  invalidValue  got "leave_empty". A point's delete takes "uses": "remove_lines".",
      ]
    `);
  });

  it('writes creates, moves and deletions of units as one step one undo reverts', async () => {
    const ports = terrainPorts();
    const map = ports.open;
    if (map === null) throw new Error('the terrain map is open');
    const before = map.model.main.script;
    const reply = await apply(ports, [
      {
        op: 'create',
        type: 'unit',
        value: { kind: 'person', seat: 0, job: 'carrier', at: { near: 'p1' }, count: 3 },
      },
      { op: 'patch', type: 'unit', id: 'u2', value: { at: '12,16', label: 'Ulf' } },
      remove('u3'),
    ]);
    expect(reply.isError).toBe(false);
    expect(map.model.main.script.units.map((unit) => unit.id)).toEqual(['u1', 'u2', 'u4', 'u5', 'u6', 'u7']);
    map.history.undo();
    expect(map.model.main.script).toBe(before);
  });
});
