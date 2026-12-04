import { UNARMED_SOLDIER_JOB } from '@open-northland/data';
import { describe, expect, it } from 'vitest';
import { rulesScript } from '../../../../editor/test/fixtures/rules.js';
import { applyEdits } from '../../../src/edits/index.js';
import { createAgentSession } from '../../../src/session/index.js';
import { agentMapPort, agentModel, agentPorts, type TestPorts } from '../../support/agent-map.js';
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
  const jobs = [...names.jobs, UNARMED_SOLDIER_JOB];
  return { ...ports, content: { ...ports.content, names: { ...names, jobs } } };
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
        "u1 headquarters of set viking of seat 0 at 9,14 | moved from 8,14",
      ]
    `);
    const { without: _, ...held } = handGround(terrainModel());
    const ports = agentPorts(agentMapPort(terrainModel()), handPlacement(held));
    const kept = await apply([patch('u1', { at: '9,14' })], ports);
    expect(body(kept.text)).toMatchInlineSnapshot(`
      [
        "ops[0].value.at  cannotStand  got "9,14": a headquarters of set viking may not stand there (blocked). Nearest node that takes it: 9,12 (door 9,14); find_spots gives more.",
      ]
    `);
  });

  it('gives a unit another seat, job, label and group in one patch', async () => {
    const ports = soldierPorts();
    const reply = await apply(
      [
        { op: 'create', type: 'group', as: '$guard', value: { kind: 'people', label: 'Guard' } },
        patch('u2', { seat: 1, job: UNARMED_SOLDIER_JOB, label: 'Ulf', group: '$guard' }),
      ],
      ports,
    );
    expect(body(reply.text)).toMatchInlineSnapshot(`
      [
        "names: $guard=gp1",
        "gp1 people group "Guard" | new | etag 3578d2f8b408",
        "u2 "Ulf" soldier of seat 1 at 10,16 group gp1 | seat 0 -> 1, job carrier -> soldier_unarmed, label "" -> "Ulf", group none -> gp1",
      ]
    `);
    expect(ports.open?.model.main.script.units.find((unit) => unit.id === 'u2')).toMatchInlineSnapshot(`
      {
        "group": "gp1",
        "hx": 10,
        "hy": 16,
        "id": "u2",
        "kind": "person",
        "label": "Ulf",
        "profession": "soldier",
        "seat": 1,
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
        "ops[0].value.kind  unknownKey  got key "kind". A unit keeps its kind, people and type; delete it and create another. Keys: at, seat, group, stage, job, label.",
        "ops[0].value.tribe  unknownKey  got key "tribe". A unit keeps its kind, people and type; delete it and create another. Keys: at, seat, group, stage, job, label.",
        "ops[0].value  missingField  A unit's patch writes at, seat, group, stage, job, label.",
        "ops[1].value.at  invalidValue  u4 is an animal; the editor places animals as herds, and a patch writes only its group and label.",
        "Read search_catalogue concept "ops" (missingField).",
      ]
    `);
  });

  it("gives a seat's last headquarters away only with the consent its deletion asks", async () => {
    const ports = () => agentPorts(agentMapPort(agentModel(rulesScript(), { subMaps: false })));
    const give = patch('u2', { seat: 2 });

    const asked = await apply([give], ports());
    const given = await apply([{ ...give, uses: 'leave_empty' }], ports());
    const swapped = await apply([give, { op: 'delete', type: 'unit', id: 'u2' }], ports());
    const other = await apply([{ ...patch('u3', { label: 'Bjorn' }), uses: 'remove_lines' }], ports());

    expect(body(asked.text)).toEqual([
      'ops[0].value.seat  inUse  u2 is the last headquarters of seat 1, its start; given to seat 2, seat 1 starts with the units it owns. Create its new headquarters in this batch, or write "uses": "leave_empty" to give it all the same.',
    ]);
    expect(given.isError, given.text).toBe(false);
    expect(swapped.text).toContain('ops[1].id  sameTarget');
    const headquarters = { kind: 'building', seat: 0, building: 'headquarters', at: { near: { seat: 0 } } };
    const replaced = await apply([
      patch('u1', { seat: 1 }),
      { op: 'create', type: 'unit', value: headquarters },
    ]);
    expect(replaced.isError, replaced.text).toBe(false);
    expect(body(other.text)).toEqual([
      'ops[0].uses  invalidValue  got "remove_lines". Only a unit\'s patch takes "uses": "leave_empty", which gives a seat\'s last headquarters to another seat.',
    ]);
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
