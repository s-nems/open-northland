import { describe, expect, it } from 'vitest';
import { applyEdits } from '../../../src/edits/index.js';
import { createAgentSession } from '../../../src/session/index.js';
import { agentMapPort, agentPorts, type TestPorts } from '../../support/agent-map.js';
import { handGround, handPlacement, terrainModel, terrainPorts } from '../../support/terrain-map.js';

const apply = (ops: readonly unknown[], ports: TestPorts = terrainPorts()) =>
  applyEdits(ports, createAgentSession(), { note: 'Units', ops });

const patch = (id: string, value: Readonly<Record<string, unknown>>) => ({
  op: 'patch',
  type: 'unit',
  id,
  value,
});

/** The rows of an answer after its header and summary line, up to the check delta. */
function body(text: string): string[] {
  const rows = text.split('\n').slice(2);
  const checks = rows.findIndex((line) => line.startsWith('checks'));
  return checks < 0 ? rows : rows.slice(0, checks);
}

/** Ports whose data pack also has the trade `soldier`. */
function soldierPorts(): TestPorts {
  const ports = terrainPorts();
  const { names } = ports.content;
  return { ...ports, content: { ...ports.content, names: { ...names, jobs: [...names.jobs, 'soldier'] } } };
}

describe('apply_edits patching units', () => {
  it('moves a person, refusing a node another unit stands on', async () => {
    const moved = await apply([patch('u2', { at: '12,16' })]);
    expect(body(moved.text)).toMatchInlineSnapshot(`
      [
        "u2 carrier of seat 0 at 12,16 | moved from 10,16",
      ]
    `);
    const onto = await apply([patch('u2', { at: '30,14' })]);
    expect(body(onto.text)).toMatchInlineSnapshot(`
      [
        "ops[0].value.at  cannotStand  got "30,14": a person may not stand there (blocked: u3 stands in its way). Nearest node that takes it: 29,13; find_spots gives more.",
      ]
    `);
  });

  it('moves a building onto its own old ground, which it leaves', async () => {
    const reply = await apply([patch('u1', { at: '9,14' })]);
    expect(body(reply.text)).toMatchInlineSnapshot(`
      [
        "u1 viking hq level 0 of seat 0 at 9,14 | moved from 8,14",
      ]
    `);
    const { without: _, ...held } = handGround(terrainModel());
    const ports = agentPorts(agentMapPort(terrainModel()), handPlacement(held));
    const kept = await apply([patch('u1', { at: '9,14' })], ports);
    expect(body(kept.text)).toMatchInlineSnapshot(`
      [
        "ops[0].value.at  cannotStand  got "9,14": a building of house viking hq level 0 may not stand there (blocked). Nearest node that takes it: 9,12 (door 9,14); find_spots gives more.",
      ]
    `);
  });

  it('gives a unit another seat, job, label and group in one patch', async () => {
    const ports = soldierPorts();
    const reply = await apply(
      [
        { op: 'create', type: 'group', as: '$guard', value: { kind: 'people', label: 'Guard' } },
        patch('u2', { seat: 1, job: 'soldier', label: 'Ulf', group: '$guard' }),
      ],
      ports,
    );
    expect(body(reply.text)).toMatchInlineSnapshot(`
      [
        "names: $guard=g1",
        "g1 people group no. 1 "Guard" | new | etag 34d5eff3ed75",
        "u2 "Ulf" soldier of seat 1 at 10,16 group g1 | seat 0 -> 1, job carrier -> soldier, label "" -> "Ulf", group none -> g1",
      ]
    `);
    expect(ports.open?.model.main.script.units.find((unit) => unit.id === 'u2')).toMatchInlineSnapshot(`
      {
        "group": "g1",
        "hx": 10,
        "hy": 16,
        "id": "u2",
        "job": "soldier",
        "kind": "person",
        "label": "Ulf",
        "seat": 1,
        "tribe": "viking",
      }
    `);
  });

  it("refuses what a unit keeps and an animal's move", async () => {
    const reply = await apply([
      patch('u2', { kind: 'building', tribe: 'frank' }),
      patch('u4', { at: '30,8' }),
    ]);
    expect(body(reply.text)).toMatchInlineSnapshot(`
      [
        "ops[0].value.kind  unknownKey  got key "kind". A unit keeps its kind, people and type; delete it and create another. Keys: at, seat, group, level, job, label.",
        "ops[0].value.tribe  unknownKey  got key "tribe". A unit keeps its kind, people and type; delete it and create another. Keys: at, seat, group, level, job, label.",
        "ops[0].value  missingField  A unit's patch writes at, seat, group, level, job, label.",
        "ops[1].value.at  invalidValue  u4 is an animal; the editor places animals as herds, and a patch writes only its group and label.",
        "Read search_catalogue concept "ops" (missingField).",
      ]
    `);
  });

  it("heads the next answer with the player's move of a unit", async () => {
    const ports = terrainPorts();
    const session = createAgentSession();
    await applyEdits(ports, session, { note: 'Name him', ops: [patch('u2', { label: 'Ulf' })] });
    const model = ports.open?.model;
    if (model === undefined) throw new Error('the terrain map is open');
    const { script } = model.main;
    const units = script.units.map((unit) => (unit.id === 'u3' ? { ...unit, hx: unit.hx - 1 } : unit));
    model.setDocument(null, 'script', { ...script, units }, ['objects']);
    const next = await applyEdits(ports, session, {
      note: 'Rename him',
      ops: [patch('u2', { label: 'Bjorn' })],
    });
    expect(next.text.split('\n')[0]).toContain('| 1 player edit since your last call: u3');
  });
});
