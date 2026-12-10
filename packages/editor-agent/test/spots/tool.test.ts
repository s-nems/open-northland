import { hexDistanceBetween } from '@open-northland/data';
import { ScriptDocument } from '@open-northland/map-format';
import { describe, expect, it } from 'vitest';
import { createAgentSession } from '../../src/session/index.js';
import { discNodes, MAX_DISTANCE, SPOT_SEARCH_NODES } from '../../src/spots/index.js';
import { callTool } from '../../src/tools/index.js';
import { terrainModel, terrainPorts, terrainScript } from '../support/terrain-map.js';

const find = (args: unknown) => callTool(terrainPorts(), createAgentSession(), 'find_spots', args);

/** The `n. hx,hy` nodes of an answer, in its order. */
const nodes = (text: string): string[] =>
  [...text.matchAll(/^\d+\. (\d+,\d+)/gm)].map((match) => match[1] ?? '');

/** The rejection counts an answer prints, by their words. */
const rejected = (text: string): string => /[Rr]ejected: ([^.]*)\./.exec(text)?.[1] ?? '';

describe('find_spots', () => {
  it('gives the nearest spots for a person round a seat, from its headquarters', async () => {
    const reply = await find({ for: 'person', near: { seat: 0 }, count: 4 });
    expect(reply.isError).toBe(false);
    expect(reply.text).toMatchInlineSnapshot(`
      "map "Dolina" | scope main | rev 0
      Spots for a person near seat 0's headquarters u1 at 8,14, within 30 hexes.
      4 of 4 asked, nearest first:
      1. 7,13  1 hex, c1 (land, 476 nodes)
      2. 8,13  1 hex, c1 (land, 476 nodes)
      3. 7,14  1 hex, c1 (land, 476 nodes)
      4. 7,15  1 hex, c1 (land, 476 nodes)
      Looked at 6 nodes nearest first; rejected: blocked 2 (another building's walls or margin 2)."
    `);
  });

  it('gives the same spots in the same order on every call, nearest first then by row and column', async () => {
    const args = { for: 'person', near: '20,8', count: 12, max_distance: 8 };
    const first = await find(args);
    const second = await find(args);
    expect(second.text).toBe(first.text);
    const found = nodes(first.text);
    expect(found).toHaveLength(12);
    expect(found.slice(0, 3)).toEqual(['17,6', '23,6', '16,7']);
    const order = found.map((node) => {
      const [hx = 0, hy = 0] = node.split(',').map(Number);
      return [hexes('20,8', node), hy, hx];
    });
    const sorted = [...order].sort(
      (a, b) => (a[0] ?? 0) - (b[0] ?? 0) || (a[1] ?? 0) - (b[1] ?? 0) || (a[2] ?? 0) - (b[2] ?? 0),
    );
    expect(order).toEqual(sorted);
  });

  it('takes a node in every form it is written in, and lists the forms when one is wrong', async () => {
    const plain = await find({ for: 'person', near: '20,8', count: 3 });
    for (const near of [{ node: '20,8' }, { x: 20, y: 8 }, { hx: 20, hy: 8 }, [20, 8]])
      expect((await find({ for: 'person', near, count: 3 })).text).toBe(plain.text);
    const wrong = await find({ for: 'person', near: { place: '20,8' } });
    expect(wrong.text).toContain(
      'near: an anchor is a node ("hx,hy", {"hx": n, "hy": n}, {"x": n, "y": n}, [hx, hy] or {"node": "hx,hy"}), a place or continent id, {"seat": n} or {"between": [a, b]}.',
    );
  });

  it('starts from the first unit of a seat without headquarters, and says so', async () => {
    const reply = await find({ for: 'person', near: { seat: 1 }, count: 1 });
    expect(reply.text).toContain("near seat 1's first unit u3 at 30,14 (it has no headquarters)");
  });

  it('places a building of the seat near whose people raise it, with its door, never overlapping', async () => {
    const reply = await find({ for: { building: 'headquarters' }, near: { seat: 1 }, count: 3 });
    expect(reply.text).toMatchInlineSnapshot(`
      "map "Dolina" | scope main | rev 0
      Spots for a headquarters of seat 1 (headquarters of set viking) near seat 1's first unit u3 at 30,14 (it has no headquarters), within 30 hexes.
      3 of 3 asked, nearest first:
      1. 30,13  1 hex, c3 (land, 462 nodes), door 30,15
      2. 28,15  2 hexes, c3 (land, 462 nodes), door 28,17
      3. 31,16  2 hexes, c3 (land, 462 nodes), door 31,18
      Looked at 19 nodes nearest first; rejected: spacing 12, blocked 4 (a unit standing there 4).
      It takes 6 nodes, 2 under its walls: a node is rejected when any of them is taken or its ground takes no building, counted under the first such node."
    `);
  });

  it.each([
    ['water', { for: 'person', near: 'p2' }, 'water 1'],
    ['not water', { for: 'point', on: 'water', near: 'p1' }, 'not water 1'],
    ['too steep', { for: 'person', near: '7,19' }, 'too steep 1'],
    ['blocked', { for: 'person', near: '10,6' }, 'blocked 1 (trees 1)'],
    ['off the map', { for: { area: 2 }, near: '0,0' }, 'off the map 1'],
    ['other continent', { for: 'person', near: '31,14', same_continent_as: 'c1' }, 'other continent 1'],
    ['not reachable', { for: 'person', near: '11,8', reachable_from: { seat: 0 } }, 'not reachable 1'],
    ['avoided', { for: 'person', near: 'p1', avoid: [{ near: 'p1' }] }, 'avoided 1'],
    ['smaller body', { for: 'person', near: 'p1', min_body_nodes: 1000 }, 'smaller body 1'],
  ])('rejects a node for %s', async (_reason, args, counted) => {
    const reply = await find({ ...args, max_distance: 0 });
    expect(reply.isError).toBe(false);
    expect(rejected(reply.text)).toBe(counted);
  });

  it('keeps spots min_spacing hexes apart and counts the nodes too close', async () => {
    const reply = await find({ for: 'person', near: '24,8', count: 3, min_spacing: 4 });
    const found = nodes(reply.text);
    expect(found).toHaveLength(3);
    for (const [at, a] of found.entries())
      for (const b of found.slice(at + 1)) expect(hexes(a, b)).toBeGreaterThanOrEqual(4);
    expect(rejected(reply.text)).toContain('spacing');
  });

  it('keeps spots among a kind of object, by its share of the nodes round them', async () => {
    const among = { objects: 'tree', within: 2, min_density: 0.6 };
    const grove = await find({ for: 'point', near: '13,8', count: 1, among });
    expect(nodes(grove.text)).toEqual(['11,8']);
    expect(grove.text).toContain('trees 12 of 19 nodes round it');
    expect(rejected(grove.text)).toMatch(/^too few of the objects round it \d+$/);
  });

  it('keeps spots out of the whole of an avoided square, its corners too', async () => {
    const base = terrainScript();
    const square = { id: 'sq9', kind: 'square', hx: 30, hy: 10, range: 3 };
    const script = ScriptDocument.parse({ ...base, places: [...base.places, square] });
    const reply = await callTool(terrainPorts(terrainModel(script)), createAgentSession(), 'find_spots', {
      for: 'person',
      near: 'sq9',
      avoid: [{ near: 'sq9' }],
      count: 30,
    });
    const found = nodes(reply.text).map((node) => node.split(',').map(Number));
    expect(found.length).toBeGreaterThan(0);
    for (const [hx = 0, hy = 0] of found)
      expect(Math.abs(hx - square.hx) <= square.range && Math.abs(hy - square.hy) <= square.range).toBe(
        false,
      );
    expect(reply.text).toContain('whole');
  });

  it('names the places a plan defends round each spot, and keeps spots out of them on request', async () => {
    const defend = { kind: 'defend', weight: 1, condition: 'always', area: 'a1', soldiers: { min: 1 } };
    const script = ScriptDocument.parse({
      ...terrainScript(),
      computer: [{ seat: 1, conditions: [], tasks: [defend] }],
    });
    const call = (args: unknown) =>
      callTool(terrainPorts(terrainModel(script)), createAgentSession(), 'find_spots', args);
    const inside = await call({ for: 'person', near: 'a1', count: 1 });
    expect(inside.text).toContain('in a1 "Camp" (defended by seat 1)');
    const others = [{ defended_by: 'others' }];
    const outside = await call({ for: 'person', near: 'a1', count: 1, avoid: others });
    expect(outside.text).toContain('avoiding areas any plan defends (the search names no seat) (1 place)');
    expect(outside.text).not.toContain('in a1');
    expect(rejected(outside.text)).toMatch(/^avoided \d+/);
    const own = await call({ for: { vehicle: 'cart', seat: 1 }, near: 'a1', count: 1, avoid: others });
    expect(own.text).toContain('avoiding areas a plan of a seat but 1 defends (0 places)');
  });

  it('searches no wider than the nodes it may look at cover whole, and then advises moving near', async () => {
    expect(discNodes(MAX_DISTANCE)).toBeLessThanOrEqual(SPOT_SEARCH_NODES);
    expect(discNodes(MAX_DISTANCE + 1)).toBeGreaterThan(SPOT_SEARCH_NODES);
    const widest = await find({ for: { area: 20 }, near: '20,14', max_distance: MAX_DISTANCE });
    expect(widest.text.split('\n').at(-1)).toBe(
      'Try: move near (max_distance is at its widest; {"between": [a, b]} names a node between two), or drop a requirement; read_terrain shows why nodes fail.',
    );
  });

  it('names the forms of what to fit where for or avoid is none of them', async () => {
    const reply = await find({ for: 'x', near: '1,1', avoid: [{ defended: 1 }] });
    expect(reply.text).toContain(
      'badArgument  for: for is "person", "point", {"building": type, "set"?, "variant"?, "stage"?, "seat"?}, {"vehicle": type, "seat"?} or {"area": range}.',
    );
    expect(reply.text).toContain(
      'badArgument  avoid[0]: an avoid entry is {"near": anchor, "distance"?: hexes} or {"defended_by": seat | "others"}.',
    );
  });

  it('finds no spot across the water on foot, and names the nearest node failing only that', async () => {
    const reply = await find({ for: 'person', near: '30,10', reachable_from: { seat: 0 }, max_distance: 3 });
    expect(reply.text).toMatchInlineSnapshot(`
      "map "Dolina" | scope main | rev 0
      Spots for a person near node 30,10, within 3 hexes, reachable on foot from seat 0's headquarters u1 at 8,14.
      No spot: none of the 37 nodes within 3 hexes fits. Rejected: blocked 1 (a unit standing there 1), not reachable 36.
      Nearest miss: 30,10, 0 hexes from near, where every other requirement holds: it fails "not reachable", the first reason found there.
      Try: widen max_distance (at most 81), move near, or drop a requirement; read_terrain shows why nodes fail."
    `);
  });

  it('gives the steps on foot of each spot reachable from the start of a walk', async () => {
    const reply = await find({ for: 'person', near: 'p1', count: 2, reachable_from: { seat: 0 } });
    expect(reply.text).toContain('1. 6,10  0 hexes, 4 steps on foot, c1');
  });

  it('keeps spots on the continent of an anchor or a continent id', async () => {
    const byId = await find({ for: 'person', near: 'p2', count: 3, same_continent_as: 'c3' });
    const byAnchor = await find({ for: 'person', near: 'p2', count: 3, same_continent_as: { seat: 1 } });
    expect(nodes(byAnchor.text)).toEqual(nodes(byId.text));
    expect(byId.text).toContain(', c3');
    expect(byId.text).not.toContain(', c1');
    expect(byAnchor.text).toContain("on c3, the continent of seat 1's first unit u3 at 30,14");
  });

  it('starts halfway along the walk between two anchors, else on the straight line', async () => {
    const walk = await find({ for: 'person', near: { between: ['p1', '10,16'] }, count: 1 });
    expect(walk.text.split('\n')[1]).toMatchInlineSnapshot(
      `"Spots for a person near node 7,14, halfway from p1 (point "Hill" at 6,10) to node 10,16 along the walk of 8 steps, within 30 hexes."`,
    );
    const line = await find({
      for: 'person',
      near: { between: ['p1', '10,16'], along: 'line', at: 0.25 },
      count: 1,
    });
    expect(line.text.split('\n')[1]).toMatchInlineSnapshot(
      `"Spots for a person near node 7,12, 25% of the way from p1 (point "Hill" at 6,10) to node 10,16 on the straight line (as asked), within 30 hexes."`,
    );
    const across = await find({ for: 'point', near: { between: ['p1', { seat: 1 }] }, count: 1 });
    expect(across.text.split('\n')[1]).toMatchInlineSnapshot(
      `"Spots for a point near node 18,12, halfway from p1 (point "Hill" at 6,10) to seat 1's first unit u3 at 30,14 (it has no headquarters) on the straight line (no walk joins them), within 30 hexes."`,
    );
  });

  it('takes a continent or water body id as an anchor, at its centre', async () => {
    const reply = await find({ for: 'point', on: 'water', near: 'c2', count: 1 });
    expect(reply.text.split('\n')[1]).toMatchInlineSnapshot(
      `"Spots for a point on water near c2 (water body of 182 nodes, box 16,0 to 23,27, centre 20,13), within 30 hexes."`,
    );
  });

  it('sails a ship on water, fits an area on one side, and a point anywhere', async () => {
    const ship = await find({ for: { vehicle: 'longship' }, near: 'p2', count: 1 });
    expect(nodes(ship.text)).toEqual(['20,14']);
    const area = await find({ for: { area: 3 }, near: 'p1', count: 1 });
    expect(area.text).toContain('Spots for an area of range 3 on land');
    const point = await find({ for: 'point', near: 'p2', count: 1 });
    expect(nodes(point.text)).toEqual(['20,14']);
  });

  it('refuses what it cannot search for, naming the nearest names', async () => {
    const unknown = await find({ for: { building: 'hedquarters' }, near: { seat: 0 } });
    expect(unknown.isError).toBe(true);
    expect(unknown.text).toContain(
      'unknownName  for.building: no houseType "hedquarters". Nearest: headquarters.',
    );
    const stage = await find({ for: { building: 'headquarters', stage: 3 }, near: { seat: 1 } });
    expect(stage.text).toContain(
      'badArgument  for.stage: a headquarters of seat 1 of set viking has stages 0-0.',
    );
    const noSeat = await find({ for: { building: 'headquarters' }, near: 'p1' });
    expect(noSeat.text).toContain('seatNeeded  for.seat:');
    const wet = await find({ for: 'person', on: 'water', near: 'p1' });
    expect(wet.text).toContain('badArgument  on: a person never stands on water.');
    const cart = await find({ for: { vehicle: 'cart' }, on: 'water', near: 'p1' });
    expect(cart.text).toContain('badArgument  on: a cart drives on land only.');
    const continent = await find({ for: 'person', near: 'p1', same_continent_as: 'c9' });
    expect(continent.text).toContain(
      'unknownId  same_continent_as: no continent or water body c9; this scope has c1 to c3',
    );
  });
});

/** Hex distance between two `hx,hy` nodes, through what the tools print. */
function hexes(a: string, b: string): number {
  const [ax = 0, ay = 0] = a.split(',').map(Number);
  const [bx = 0, by = 0] = b.split(',').map(Number);
  return hexDistanceBetween(ax, ay, bx, by);
}
