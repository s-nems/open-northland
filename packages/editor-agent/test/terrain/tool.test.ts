import { describe, expect, it } from 'vitest';
import { createAgentSession } from '../../src/session/index.js';
import { callTool } from '../../src/tools/index.js';
import { agentMapPort, agentPorts } from '../support/agent-map.js';
import { handPlacement, terrainModel, terrainPorts } from '../support/terrain-map.js';

const read = (args: unknown, ports = terrainPorts()) =>
  callTool(ports, createAgentSession(), 'read_terrain', args);

describe('read_terrain', () => {
  it('reads one node in full', async () => {
    const reply = await read({ at: '8,16' });
    expect(reply.isError).toBe(false);
    expect(reply.text).toMatchInlineSnapshot(`
      "map "Dolina" | scope main | rev 0
      node 8,16, an even row; neighbours 7,15, 8,15, 7,16, 9,16, 7,17, 8,17
      ground land, material "meadow green", height 4, continent c1
      road: none
      object: none anchored here
      standing here: the door of u1 (building seat 0 headquarters of set viking at 8,14)
      may stand here: person no (blocked by the door of u1, a building headquarters of set viking of seat 0); building walls yes (find_spots checks a whole building); cart yes; ship no (not water)
      places covering it: none"
    `);
  });

  it('says why a node takes nobody', async () => {
    const water = await read({ at: '20,14' });
    expect(water.text).toContain('ground water, material "water shallow"');
    expect(water.text).toContain(
      'may stand here: person no (water); building walls no (water); cart no (water); ship yes',
    );
    expect(water.text).toContain('places covering it: p2 point "Bay" at 20,14');
    const steep = await read({ at: '7,19' });
    expect(steep.text).toContain('person no (too steep)');
    const building = await read({ at: '8,14' });
    expect(building.text).toContain('standing here: u1 building seat 0 headquarters of set viking');
    expect(building.text).toContain(
      'person no (blocked by u1, a building headquarters of set viking of seat 0)',
    );
  });

  it('names what blocks a node: a unit, a building or an object', async () => {
    const carrier = await read({ at: '10,16' });
    expect(carrier.text).toContain('person no (blocked by u2, a person carrier of seat 0)');
    const tree = await read({ at: '13,8' });
    expect(tree.text).toMatch(/person no \(blocked by the object "tree 01"\)/);
    expect(tree.text).toContain('building walls no (trees: "tree 01")');
    expect((await read({ at: '7,19' })).text).toContain('building walls no (ground that takes no building)');
  });

  it('counts an area', async () => {
    const reply = await read({ box: { from: '16,10', to: '33,19' } });
    expect(reply.text).toMatchInlineSnapshot(`
      "map "Dolina" | scope main | rev 0
      area box 16,10 to 33,19: 180 nodes
      ground for a person: a person may stand 115 (64%), blocked 1 (1%; a unit standing there 1), water 64 (36%); road on 0
      building ground: walls may stand on 115 (64%); none on: water 64, a unit standing there 1 (a building fits where every node of its footprint takes it: find_spots)
      height 7 to 16
      continents here: c3 land 105, c2 water 64, c1 land 11
      objects anchored here: none
      densest trees: 5 of the 91 nodes within 5 hexes of 16,10 anchor one (5%)
      units of seat 1 (1): person carrier ×1
      places with their node here: p2 point "Bay" at 20,14; a1 area "Camp" at 31,18 range 2"
    `);
  });

  it('draws the ground round a seat as characters, with a legend and keys', async () => {
    const reply = await read({ around: { near: { seat: 0 }, distance: 6 }, grid: true });
    expect(reply.text).toMatchInlineSnapshot(`
      "map "Dolina" | scope main | rev 0
      area within 6 hexes of seat 0's headquarters u1 at 8,14: 127 nodes, in the box 2,8 to 14,20
      ground for a person: a person may stand 99 (78%), blocked 8 (6%; trees 5, another building's walls or margin 2, a unit standing there 1), too steep 20 (16%); road on 7
      building ground: walls may stand on 95 (75%); none on: ground that takes no building 20, another building's walls or margin 6, trees 5, a unit standing there 1 (a building fits where every node of its footprint takes it: find_spots)
      height 0 to 6
      continents here: c1 land 127
      objects anchored here: tree 01 ×5
      densest trees: 12 of the 91 nodes within 5 hexes of 8,8 anchor one (13%)
      units of seat 0 (2): building headquarters of set viking ×1, person carrier ×1
      buildings: u1 seat 0 headquarters of set viking at 8,14
      places with their node here: p1 point "Hill" at 6,10
      grid: nodes 2,8 to 14,20, 13 x 13 characters, 1 node each
      Legend: . land a person may stand on, = road a person may stand on, # blocked (an object, a building's ground or a unit stands there), ^ too steep (or ground nobody walks), ~ water, 0-9 A-F a unit of that seat, ! a wild unit, H a building's walls, + its door, a-z a place's node (key below), * more places, a space off the map.
      One character per node, the first of: a seat's unit, a building, a place, a wild unit, a road, else the ground. Each row starts with its hy; the column labels give hx every 10 characters. Rows are drawn unshifted, but on the map an odd row sits half a node east: on an odd row hx,hy touches hx and hx+1 on the rows above and below, on an even row hx-1 and hx.
      Check a node read off the grid with at, or take it from find_spots, before writing it.
         2         12
         |         |
       8 ^^.....#...#.
       9 ^......#..#..
      10 ^^^.a...###..
      11 ^^...........
      12 ^^..=======..
      13 ^............
      14 ^^^...HH.....
      15 ^^...........
      16 ^^....+.0....
      17 ^............
      18 ^^^.^^^......
      19 ^^..^^^......
      20 ^^..^^^......
      places: a p1 point "Hill" at 6,10
      buildings: u1 seat 0 headquarters of set viking at 8,14, door 8,16"
    `);
  });

  it('refuses a call naming no area, two of them, or a grid of one node', async () => {
    expect((await read({})).text).toContain('badArgument  pass exactly one of at, box or around.');
    expect((await read({ at: '1,1', box: { from: '0,0', to: '2,2' } })).text).toContain('pass exactly one');
    expect((await read({ at: '8,16', grid: true })).text).toContain('grid draws an area');
    expect((await read({ at: '99,99' })).text).toContain(
      'offMap  at: node 99,99 is off the map; nodes run hx 0-39, hy 0-27.',
    );
    expect((await read({ around: { near: 'p9', distance: 2 } })).text).toContain('unknownId  around.near:');
  });

  it('refuses while the host has no ground yet, saying why', async () => {
    const reply = await read({ at: '1,1' }, agentPorts(agentMapPort(terrainModel()), handPlacement(null)));
    expect(reply.isError).toBe(true);
    expect(reply.text).toContain(
      'terrainUnavailable  The test host has no ground for this scope. Retrying at once will not help; call again after other work.',
    );
  });
});
