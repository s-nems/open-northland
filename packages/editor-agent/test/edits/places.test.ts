import { ROUTE_NODES_MAX, ROUTE_NODES_MIN } from '@open-northland/map-format';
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

  it("gives a point each seat has one of a seat's own node, noting it on water, and refuses one on a point for all", async () => {
    const ports = terrainPorts();
    const seatNodes = [{ seat: 1, node: '20,14' }];
    const made = await apply(
      { ops: [{ op: 'create', type: 'point', value: { node: '24,8', perSeat: true, seatNodes } }] },
      ports,
    );
    expect(made.isError, made.text).toBe(false);
    expect(made.text).toContain('p3 point at 24,8, one for each seat, seat 1 at 20,14 | new');
    expect(notes(made.text)).toEqual([
      'note: p3 of seat 1 at 20,14 is water: what a rule sends or spawns there stands elsewhere. Nearest node a person may stand on: 17,14.',
    ]);
    const place = ports.open?.model.main.script.places.find(({ id }) => id === 'p3');
    expect(place).toMatchObject({ perSeat: true, seatNodes: [{ seat: 1, hx: 20, hy: 14 }] });

    const alone = await apply(
      { ops: [{ op: 'patch', type: 'point', id: 'p1', value: { seatNodes } }] },
      ports,
    );
    expect(alone.text).toContain('seatNodes stand only beside perSeat true');
    const cleared = await apply(
      { ops: [{ op: 'patch', type: 'point', id: 'p3', value: { seatNodes: null } }] },
      ports,
    );
    expect(cleared.isError, cleared.text).toBe(false);
    expect(ports.open?.model.main.script.places.find(({ id }) => id === 'p3')).not.toHaveProperty(
      'seatNodes',
    );
  });

  it('creates a route through its nodes in order, noting each node nobody may stand on', async () => {
    const ports = terrainPorts();
    const reply = await apply(
      {
        ops: [
          {
            op: 'create',
            type: 'route',
            as: '$road',
            value: { nodes: ['24,8', '20,14', [17, 14]], label: 'Road' },
          },
        ],
      },
      ports,
    );
    expect(reply.isError, reply.text).toBe(false);
    expect(reply.text).toContain('rt1 route "Road" through 24,8 -> 20,14 -> 17,14 | new');
    expect(notes(reply.text)).toEqual([
      'note: rt1 node 1 at 20,14 is water: a march on land along the route may pass it by, a ship sails through it. Nearest node a person may stand on: 17,14.',
    ]);
    expect(ports.open?.model.main.script.places.find(({ id }) => id === 'rt1')).toEqual({
      id: 'rt1',
      kind: 'route',
      nodes: [
        { hx: 24, hy: 8 },
        { hx: 20, hy: 14 },
        { hx: 17, hy: 14 },
      ],
      label: 'Road',
    });
  });

  it('redraws and renames a route by patch as one undo step, noting only the nodes it newly stands on', async () => {
    const ports = terrainPorts();
    await apply({ ops: [{ op: 'create', type: 'route', value: { nodes: ['24,8', '20,14'] } }] }, ports);
    const redrawn = await apply(
      {
        ops: [
          {
            op: 'patch',
            type: 'route',
            id: 'rt1',
            value: { nodes: ['20,14', '10,6', '24,8'], label: 'Trail' },
          },
        ],
      },
      ports,
    );
    expect(redrawn.isError, redrawn.text).toBe(false);
    expect(redrawn.text).toContain('rt1 route "Trail" through 20,14 -> 10,6 -> 24,8 | changed');
    expect(notes(redrawn.text)).toEqual([
      'note: rt1 node 1 at 10,6 is blocked: a march along the route may pass it by. Nearest node a person may stand on: 9,5.',
    ]);
    const route = () => ports.open?.model.main.script.places.find(({ id }) => id === 'rt1');
    expect(route()).toMatchObject({
      nodes: [
        { hx: 20, hy: 14 },
        { hx: 10, hy: 6 },
        { hx: 24, hy: 8 },
      ],
    });
    ports.open?.history.undo();
    expect(route()).toMatchObject({
      nodes: [
        { hx: 24, hy: 8 },
        { hx: 20, hy: 14 },
      ],
    });
  });

  it('refuses a route of too few or too many nodes, a node off the map, and the keys of a place on one node', async () => {
    const many = Array.from({ length: ROUTE_NODES_MAX + 1 }, () => '24,8');
    const reply = await apply({
      ops: [
        { op: 'create', type: 'route', value: { nodes: ['24,8'] } },
        { op: 'create', type: 'route', value: { nodes: many } },
        { op: 'create', type: 'route', value: { nodes: ['24,8', '99,1'] } },
        { op: 'create', type: 'route', value: { node: '24,8', range: 2, perSeat: true } },
      ],
    });
    expect(reply.isError).toBe(true);
    const problems = reply.text.split('\n').filter((line) => line.startsWith('ops['));
    expect(problems).toEqual([
      `ops[0].value.nodes  invalidValue  got 1 nodes. nodes takes a list of ${ROUTE_NODES_MIN} to ${ROUTE_NODES_MAX} nodes "hx,hy" of the map in walking order, as find_spots and the reads print them.`,
      `ops[1].value.nodes  invalidValue  got ${ROUTE_NODES_MAX + 1} nodes. nodes takes a list of ${ROUTE_NODES_MIN} to ${ROUTE_NODES_MAX} nodes "hx,hy" of the map in walking order, as find_spots and the reads print them.`,
      'ops[2].value.nodes[1]  offMap  got "99,1". The map\'s nodes run hx 0-39, hy 0-27.',
      'ops[3].value.node  unknownKey  got key "node". A route leads through nodes, a list in walking order. Keys: nodes, label.',
      'ops[3].value.range  unknownKey  got key "range". A route has no range. Keys: nodes, label.',
      'ops[3].value.perSeat  unknownKey  got key "perSeat". A route is one place for every seat. Keys: nodes, label.',
      `ops[3].value.nodes  missingField  nodes is needed: a list of ${ROUTE_NODES_MIN} to ${ROUTE_NODES_MAX} nodes "hx,hy" of the map in walking order, as find_spots and the reads print them.`,
    ]);
    expect(reply.text).not.toContain('rt1');
  });

  it('writes without a note while the host has no ground', async () => {
    const ports = agentPorts(agentMapPort(terrainModel()), handPlacement(null));
    const reply = await apply({ ops: [{ op: 'create', type: 'point', value: { node: '20,14' } }] }, ports);
    expect(reply.isError).toBe(false);
    expect(notes(reply.text)).toEqual([]);
  });
});
