import { ScriptDocument } from '@open-northland/map-format';
import { describe, expect, it } from 'vitest';
import { rulesScript } from '../../../editor/test/fixtures/rules.js';
import { readPlayers } from '../../src/players/index.js';
import { createAgentSession } from '../../src/session/index.js';
import { agentMapPort, agentModel, agentPorts } from '../support/agent-map.js';

const portsOf = () => agentPorts(agentMapPort(agentModel(rulesScript(), { subMaps: false })));

describe('read_players', () => {
  it("reads the seats, stances, ending, modules and start in one answer and points at a seat's plan", async () => {
    const reply = await readPlayers(portsOf(), createAgentSession(), {});
    expect(reply.isError).toBe(false);
    expect(reply.text).toMatchInlineSnapshot(`
      "map "Dolina" | scope main | rev 0
      Seats (3; a plan runs only on a computer or mapAi seat; for any other seat the player first sets its control to Computer or Map AI in the editor's Players stage). Controls here: human: a person plays it, and left untaken it stands idle; mapAi: the computer plays it with the map's plan, and a lobby peace does not hold it back; computer: the game's computer player plays it.
      seat 0: human, viking, blue, start 2,2 (first unit u1), no plan
      seat 1: mapAi, viking, red, start 4,4 (headquarters u2), plan (1 condition, 2 tasks)
      seat 2: computer, frank, yellow, no start (owns no unit), no plan
      Stances (from->to, neutral unless written; the format has no teams; write with type "stance", id "from->to"): none written.
      Ending (scenario): The map ends by its own rules: a win (winMatch) in 1 played rule, a loss (loseMatch) in 0 played rules. | etag fd45758aa4db | value {"choice":"ownRules"}
      Modules (type "module", id its name):
        gearSchedule: off | etag 74234e98afe7
        deathDrops: off | etag 74234e98afe7
        mode: off | etag 74234e98afe7
      Start (type "start", id the list):
        papers: 0 | etag 4f53cda18c2b | []
        bans: 0 | etag 4f53cda18c2b | []
        weather: 0 | etag 4f53cda18c2b | []
      read_players with seat prints that seat in full with its plan."
    `);
  });

  it('names what each relation flag does once beside its pairs', async () => {
    const script = ScriptDocument.parse({
      ...rulesScript(),
      relationFlags: [
        { kind: 'locked', a: 0, b: 1 },
        { kind: 'locked', a: 0, b: 2 },
        { kind: 'firstMeetingSilent', a: 1, b: 2 },
      ],
    });
    const reply = await readPlayers(
      agentPorts(agentMapPort(agentModel(script, { subMaps: false }))),
      createAgentSession(),
      {},
    );
    expect(reply.text).toContain(
      'Relation flags (read only; concept "fighting"): locked 0-1, 0-2 (neither player may change the stance in the diplomacy window; rules still do); firstMeetingSilent 1-2 (the game reads nothing of it).',
    );
  });

  it("reads a seat's plan with each row's index, slot and sentence, and its etag", async () => {
    const reply = await readPlayers(portsOf(), createAgentSession(), { seat: 1 });
    expect(reply.isError).toBe(false);
    expect(reply.text).toMatchInlineSnapshot(`
      "map "Dolina" | scope main | rev 0
      seat 1: mapAi, viking, red, start 4,4 (headquarters u2), plan (1 condition, 2 tasks)
      control mapAi: the computer plays it with the map's plan, and a lobby peace does not hold it back.
      stances: 1<->0 neutral; 1<->2 neutral
      papers (index in start papers): none
      bans (index in start bans): none
      plan of seat 1 | etag ff6ac580e76c | idle soldiers at a2
      conditions (1):
        [0] slot 3 signalRaised: signal="Atak" (sg1)
      tasks (2):
        [0] defend: while slot 3: defend area=30, 32 (range 8 hexes) (a2) min=2 max=10 weight=1; its area holds no unit at the start
        [1] spawnPeople: at once: create count=4 job=carrier point="Plaża" (p1) group="Bjarni" (g1) +once"
    `);
  });

  it("prints a task's label, what an attacked area holds at the start and whether its seat fights there yet", async () => {
    const script = rulesScript();
    const [plan] = script.computer;
    if (plan === undefined) throw new Error('the fixture has a plan');
    const raid = {
      kind: 'attack',
      label: 'Raid',
      weight: 2,
      condition: 'always',
      area: 'a9',
      soldiers: { min: 1, max: 6 },
      rally: 'p1',
      orders: 'attack',
    } as const;
    const attacking = {
      ...script,
      places: [...script.places, { id: 'a9', kind: 'area', hx: 4, hy: 4, range: 3 } as const],
      units: script.units.map((unit) => ({ ...unit, seat: 0 as const })),
      computer: [{ ...plan, tasks: [...plan.tasks, raid] }],
    };
    const read = async (stance: ScriptDocument) => {
      const ports = agentPorts(agentMapPort(agentModel(stance, { subMaps: false })));
      const reply = await readPlayers(ports, createAgentSession(), { seat: 1 });
      return reply.text.split('\n').find((line) => line.includes('[2] attack'));
    };
    expect(await read(attacking)).toBe(
      '  [2] attack "Raid": all match: attack area=4, 4 (range 3 hexes) (a9) min=1 max=6 weight=2 rally="Plaża" (p1) stance=attack; its area holds at the start seat 0: headquarters u2, 2 living (2 carrier); seat 1 holds seat 0 neutral at the start: nothing written makes it enemy, so its band fights nobody there.',
    );
    const enemy = { ...attacking, relations: [{ from: 1, to: 0, stance: 'enemy' } as const] };
    expect(await read(enemy)).toMatch(/\(2 carrier\)$/);
    const turning = {
      ...attacking,
      folders: attacking.folders.map((folder, at) =>
        at === 0
          ? {
              ...folder,
              rules: folder.rules.map((rule) =>
                rule.id === 'r1'
                  ? {
                      ...rule,
                      actions: [
                        ...rule.actions,
                        { kind: 'setStance', from: 1, to: 0, stance: 'enemy' } as const,
                      ],
                    }
                  : rule,
              ),
            }
          : folder,
      ),
    };
    expect(await read(turning)).toMatch(
      /seat 1 holds seat 0 neutral at the start: rule r1 \(setStance\) makes it enemy; until then its band fights nobody there\.$/,
    );
  });

  it("names a seat by the name typed for it, and says what the player may do with a skirmish's room seats", async () => {
    const script = rulesScript();
    const seats = script.seats.map((entry) => (entry.seat === 1 ? { ...entry, name: 't1' } : entry));
    const model = agentModel(ScriptDocument.parse({ ...script, seats }), { subMaps: false });
    model.setEditor({ ...model.editor, kind: 'skirmish' }, ['rules']);
    const reply = await readPlayers(agentPorts(agentMapPort(model)), createAgentSession(), {});
    const lines = reply.text.split('\n');
    expect(lines).toContain(
      'seat 1 "Witaj": mapAi, viking, red, start 4,4 (headquarters u2), plan (1 condition, 2 tasks)',
    );
    expect(lines).toContain(
      "Seat 0 is the lobby's (room): in single player the computer plays it unless the lobby leaves it out, so a mission meant for fewer players keeps it. You do not change seats; the player can set a seat to Computer, Map AI or Closed (out of the match) in the editor's Players stage.",
    );
  });

  it('says why a seat the computer does not run takes no plan, and refuses a seat the scope lacks', async () => {
    const ports = portsOf();
    const human = await readPlayers(ports, createAgentSession(), { seat: 0 });
    expect(human.text).toContain(
      "The computer does not run seat 0 (human), so the editor offers it no plan and apply_edits refuses one. To give it a plan, the player sets its control to Computer or Map AI in the editor's Players stage.",
    );
    const missing = await readPlayers(ports, createAgentSession(), { seat: 7 });
    expect(missing.isError).toBe(true);
    expect(missing.text).toContain('unknownSeat  got 7. This scope has the seats 0, 1, 2.');
  });
});
