import { describe, expect, it } from 'vitest';
import { rulesScript } from '../../../editor/test/fixtures/rules.js';
import { getMapOverview, WORKING_RULES } from '../../src/reads/overview.js';
import { createAgentSession } from '../../src/session/index.js';
import { agentMapPort, agentModel, agentPorts } from '../support/agent-map.js';

const overview = (ports = agentPorts(), args: unknown = {}) =>
  getMapOverview(ports, createAgentSession(), args);

describe('get_map_overview', () => {
  it('reads the fixture map as an agent first sees it', async () => {
    const ports = agentPorts();
    ports.host.shown = {
      scope: null,
      selected: ['u1', 'g1'],
      visible: { minHx: 0, maxHx: 40, minHy: 0, maxHy: 30 },
    };
    const reply = await overview(ports);
    expect(reply.isError).toBe(false);
    expect(reply.text).toMatchInlineSnapshot(`
      "map "Dolina" | scope main (by default; pass scope, one of "main", "s1", to read another) | rev 0
      Map kind: scenario. Main language: pol. Languages: pol.
      Size: 3 x 2 cells, 6 x 4 nodes (hx 0-5, hy 0-3). Positions are nodes "hx,hy", hy growing southward; distances are hexes.
      Sub-maps (1):
      s1 "Jaskinia": entered by no rule; on entry runs no rule; returns by no rule.
      This answer is about scope main; pass scope to read another. A rule names ids of its own scope only, so it cannot switch on a rule of another: the rules a sub-map runs on entry are where its work starts.
      "player N" in sentences and "seat": N in JSON are the same number.
      Seats (3; a plan runs only on a computer or mapAi seat; for any other seat the player first sets its control to Computer or Map AI in the editor's Players stage). Controls here: human: a person plays it, and left untaken it stands idle; mapAi: the computer plays it with the map's plan, and a lobby peace does not hold it back; computer: the game's computer player plays it.
      seat 0: human, viking, blue, start 2,2 (first unit) on main:c1, no plan
      seat 1: mapAi, viking, red, start 4,4 (headquarters), has plan
      seat 2: computer, frank, yellow, no start (owns no unit), no plan
      Teams: the format has none; each ordered seat pair has a stance, neutral unless written. Stances: none written. read_players prints the stances, the ending, modules, start settings and each seat's plan.
      Continents (1, at least 20 nodes each):
      main:c1: 24 nodes, box 0,0 to 5,3, centre 3,2, in the middle; seat 0 starts on it
      Water bodies: none of 20 nodes or more.
      Folders (2, 5 rules in all; read_script reads them):
      main:f1 "Start": 3 rules
      main:f2 "Koniec": 2 rules
      Things: 4 places (point 1, area 2, square 1), 2 groups (people 1, buildings 1), 3 units (person 2, building 1), 1 signal, 1 tribute, 1 text, 1 page. find_things lists them.
      Problems on the whole map: 5 block play, 2 warnings, 1 to do. get_problems lists them.
      Player: looking at scope main, nodes 0,0 to 40,30; selected main:u1, main:g1.
      Working rules:
      1. Call get_map_overview first, and again after an answer says map_changed.
      2. Never invent ids or coordinates: take ids from the read tools and every node from find_spots, read_terrain or another answer, never from memory or arithmetic.
      3. One batch per intent: put everything one request needs into one apply_edits call; each call is one undo step for the player.
      4. Read refusals fully: each row names the path, a code, what was sent and what would work.
      5. Write each text in the map's main language always, and in every other language get_map_overview lists unless the player asks otherwise; the apply_edits answer lists the languages a text still misses.
      6. You cannot save: the player saves the map."
    `);
  });

  it('defaults to the main map on a map with sub-maps, and reads a sub-map named', async () => {
    const main = await overview();
    expect(main.text.split('\n')[0]).toContain('scope main');
    const sub = await overview(agentPorts(), { scope: 's1' });
    expect(sub.text).toContain('This answer is about scope s1');
    expect(sub.text).toContain('s1:f1: 0 rules');
  });

  it('prints bare ids on a map without sub-maps', async () => {
    const reply = await overview(agentPorts(agentMapPort(agentModel(undefined, { subMaps: false }))));
    expect(reply.text).toContain('Sub-maps: none. Ids print bare.');
    expect(reply.text).toContain('\nf1 "Start": 3 rules');
  });

  it('writes a stance both seats share once', async () => {
    const script = rulesScript();
    const relations = [
      { from: 0, to: 1, stance: 'enemy' },
      { from: 1, to: 0, stance: 'enemy' },
      { from: 2, to: 0, stance: 'friend' },
    ] as const;
    const reply = await overview(
      agentPorts(agentMapPort(agentModel({ ...script, relations: [...relations] }))),
    );
    expect(reply.text).toContain('Stances: 0<->1 enemy, 2->0 friend.');
  });

  it('states the six working rules', async () => {
    const { text } = await overview();
    for (const [at, rule] of WORKING_RULES.entries()) expect(text).toContain(`${at + 1}. ${rule}`);
  });

  it('asks for a map while none is open', async () => {
    const reply = await overview(agentPorts(null));
    expect(reply).toEqual({ isError: true, text: expect.stringMatching(/^noMap {2}/) });
  });
});
