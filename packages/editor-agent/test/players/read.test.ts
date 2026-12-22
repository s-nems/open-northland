import { describe, expect, it } from 'vitest';
import { rulesScript } from '../../../editor/test/fixtures/rules.js';
import { readPlayers } from '../../src/players/index.js';
import { createAgentSession } from '../../src/session/index.js';
import { agentMapPort, agentModel, agentPorts } from '../support/agent-map.js';

const portsOf = () => agentPorts(agentMapPort(agentModel(rulesScript(), { subMaps: false })));

describe('read_players', () => {
  it("reads the seats, stances, ending, mode and start in one answer and points at a seat's plan", async () => {
    const reply = await readPlayers(portsOf(), createAgentSession(), {});
    expect(reply.isError).toBe(false);
    expect(reply.text).toMatchInlineSnapshot(`
      "map "Dolina" | scope main | rev 0
      Seats (3; a plan runs only on a computer or mapAi seat; for any other seat the player first sets its control to Computer or Map AI in the editor's Players stage). Controls here: human: a person plays it, and left untaken it stands idle; mapAi: the computer plays it with the map's plan, and a lobby peace does not hold it back; computer: the game's computer player plays it.
      seat 0: human, viking, blue, start 2,2 (first unit u1), no plan
      seat 1: mapAi, viking, red, start 4,4 (headquarters u2), plan (1 condition, 2 tasks)
      seat 2: computer, frank, yellow, no start (owns no unit), no plan
      Stances (from->to, neutral unless written; the format has no teams; write with type "stance", id "from->to"): none written.
      Ending (scenario): The map ends by its own rules: a win (winMatch) in 1 played rule, a loss (loseMatch) in 0 played rules. | etag 541159299580 | value {"choice":"ownRules"}
      Mode (type "mode"): none | etag 74234e98afe7
      Start (type "start", id the list):
        papers: 0 | etag 4f53cda18c2b | []
        bans: 0 | etag 4f53cda18c2b | []
        weather: 0 | etag 4f53cda18c2b | []
      read_players with seat prints that seat in full with its plan."
    `);
  });

  it("reads a seat's plan with each row's index, id and sentence, and its etag", async () => {
    const reply = await readPlayers(portsOf(), createAgentSession(), { seat: 1 });
    expect(reply.isError).toBe(false);
    expect(reply.text).toMatchInlineSnapshot(`
      "map "Dolina" | scope main | rev 0
      seat 1: mapAi, viking, red, start 4,4 (headquarters u2), plan (1 condition, 2 tasks)
      control mapAi: the computer plays it with the map's plan, and a lobby peace does not hold it back.
      stances: 1<->0 neutral; 1<->2 neutral
      papers (index in start papers): none
      bans (index in start bans): none
      plan of seat 1 | etag a91133fd039a | idle soldiers at a2
      conditions (1):
        [0] sg1 signalRaised: signal="Atak" (sg1)
      tasks (2):
        [0] defend: while sg1: defend area=30, 32 (range 8 hexes) (a2) min=2 max=10 weight=1; its area holds no unit at the start
        [1] spawnPeople: at once: create count=4 figure=carrier point="Plaża" (p1) group="Bjarni" (gp200) +once"
    `);
  });
});
