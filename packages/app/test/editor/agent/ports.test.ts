import { createHistory } from '@open-northland/editor/history';
import { openMapModel } from '@open-northland/editor/model';
import { createAgentSession } from '@open-northland/editor-agent/session';
import { callTool } from '@open-northland/editor-agent/tools';
import { groundTable } from '@open-northland/map-format';
import { afterEach, describe, expect, it } from 'vitest';
import { CONTENT_NAMES, openedFixture } from '../../../../editor/test/fixtures/map.js';
import { rulesScript } from '../../../../editor/test/fixtures/rules.js';
import { GROUND_VIEW } from '../../../../editor/test/support/ground.js';
import { agentMapPort, agentPortsOf } from '../../../src/editor/agent/ports.js';
import type { MapProblems } from '../../../src/editor/check/problems.js';
import { editorMessages } from '../../../src/i18n/editor/eng/index.js';
import { FIXTURE_EDITOR_CHECKS, fixtureProblems } from '../support/map-check.js';

const opened: MapProblems[] = [];

afterEach(() => {
  for (const problems of opened.splice(0)) problems.dispose();
});

/** The editor's rules fixture alone, without its sub-map, served to the agent in the editor's English. */
function englishAgent() {
  const { map } = openedFixture();
  const model = openMapModel({
    ...map,
    meta: { ...map.meta, subMaps: [] },
    main: { ...map.main, script: rulesScript() },
    subMaps: new Map(),
  });
  const history = createHistory();
  const problems = fixtureProblems(model, history);
  opened.push(problems);
  const mapPort = agentMapPort(model, history, problems);
  const ports = agentPortsOf({
    english: editorMessages,
    content: {
      names: CONTENT_NAMES,
      checks: FIXTURE_EDITOR_CHECKS,
      ground: groundTable(GROUND_VIEW),
      trade: { holds: () => true, takesBody: () => true },
    },
    map: () => mapPort,
    host: { busy: () => null, view: () => null },
  });
  const session = createAgentSession();
  return { ports, history, call: (name: string, args: unknown) => callTool(ports, session, name, args) };
}

describe('the agent ports in the editor English', () => {
  it('read the rules in the English vocabulary, summed up and in full', async () => {
    const { call } = englishAgent();
    expect((await call('read_script', {})).text).toMatchInlineSnapshot(`
      "map "Dolina" | scope main | rev 0
      5 rules.
      f1 "Start" (3 rules)
      r1 [on] "Odprawa": At the start of the game: show briefing "Strona 1" (pg1); then reveal the whole map to player 0; then switch on rule r2. Once.
      r2 [off]: When someone in group "Bjarni" (gp200) is in area "Wioska" (a1): open tribute no. 1 (tr1) from player 0 to player 1, description: "Witaj" (t1); then send signal "Atak" (sg1) to the computer of player 1; then switch on rule r3. Once.
      r3 [off, repeat, pause 60s]: When player 2 is out, not more often than every 1 min: send group "Bjarni" (gp200) to point "Plaża" (p1) (its fighters attack what they meet on the way); then switch off rule r2. Repeat.
      f2 "Koniec" (2 rules)
      r4 [on, visible, objective t1 "Witaj"]: When rule r3 has already fired: player 0 wins. Once.
      r5 [on]: As soon as it is switched on: set the weather in square 40, 42 (whole map) (sq1): snow, density 50% ("density": 5000); then switch on rule r5; then send group 0 (every person never given a group, of every player) ("group": "untaggedPeople") to point … (its fighters attack what they meet on the way). Once."
    `);
    expect((await call('read_script', { ids: ['r2'], detail: 'full' })).text).toMatchInlineSnapshot(`
      "map "Dolina" | scope main | rev 0
      1 rule matches.
      f1 "Start" (1 of 3 rules match)
      r2 [off]: When someone in group "Bjarni" (gp200) is in area "Wioska" (a1): open tribute no. 1 (tr1) from player 0 to player 1, description: "Witaj" (t1); then send signal "Atak" (sg1) to the computer of player 1; then switch on rule r3. Once.
      etag 4055b1c14bdd
      json {"id":"r2","folder":"f1","active":false,"visible":false,"skip":false,"require":"all","repeat":false,"conditions":[{"kind":"groupInArea","group":"gp200","area":"a1"}],"actions":[{"kind":"openTribute","tribute":"tr1","from":0,"to":1,"text":"t1"},{"kind":"setSignal","seat":1,"signal":"sg1","raised":true},{"kind":"switchOnRule","rule":"r3"}]}"
    `);
  });

  it('answer a batch with its sentences and the English checks, and refuse one with every problem', async () => {
    const { ports, call, history } = englishAgent();
    const applied = await call('apply_edits', {
      note: 'Add the beach reward',
      ops: [
        { op: 'create', type: 'folder', as: '$quest', value: { label: 'Beach quest' } },
        {
          op: 'create',
          type: 'rule',
          value: {
            folder: '$quest',
            label: 'Reward',
            active: false,
            conditions: [{ kind: 'groupInArea', group: 'gp200', area: 'a1' }],
            actions: [{ kind: 'winMatch', seat: 0 }],
          },
        },
      ],
    });
    expect(applied.isError).toBe(false);
    expect(applied.text).toMatchInlineSnapshot(`
      "map "Dolina" | scope main | rev 1
      Applied 2 ops as one undo step: Add the beach reward
      names: $quest=f3
      f3 "Beach quest" | new folder | etag a3b2e61b61a4
      r6 [off] "Reward": When someone in group "Bjarni" (gp200) is in area "Wioska" (a1): player 0 wins. Once.
        etag 00da41c72e4f | new
      checks after the write: 1 new
      + rules.neverSwitchedOn r6: 1 rule is off at the start and no other rule switches it on: it never fires.
      fix for r6: add {"kind": "switchOnRule", "rule": "r6"} to a rule that runs, one line per rule, or patch the rule {"active": true}.
      hint: where the player wants a new warning as it is, mark it intended: {"op":"patch","type":"check","id":"rules.neverSwitchedOn","value":{"intended":true,"subjects":["r6"]}}"
    `);
    const step = history.nextUndo;
    expect(step === null ? null : ports.words.text(step.name)).toBe('AI agent: Add the beach reward');

    const refused = await call('apply_edits', {
      note: 'Spawn the guard',
      ops: [
        {
          op: 'create',
          type: 'rule',
          value: {
            label: 'Guard',
            conditions: [{ kind: 'groupInArea', group: 'gp99', area: 'a1' }],
            actions: [{ kind: 'spawnPeople', job: 'swordsman' }],
          },
        },
      ],
    });
    expect(refused.isError).toBe(true);
    expect(refused.text).toMatchInlineSnapshot(`
      "map "Dolina" | scope main | rev 1
      Nothing was applied. 5 problems in 1 op.
      ops[0].value.conditions[0].group  unknownId  got "gp99". Nearest groups: gp200 "Bjarni".
      ops[0].value.actions[0].seat  missingField  spawnPeople needs seat: a seat 0..15. Its fields: seat, tribe?, job, point, into?, behavior?, count.
      ops[0].value.actions[0].point  missingField  spawnPeople needs point: a point id "p<n>". Its fields: seat, tribe?, job, point, into?, behavior?, count.
      ops[0].value.actions[0].count  missingField  spawnPeople needs count: a whole number, 0 or more. Its fields: seat, tribe?, job, point, into?, behavior?, count.
      ops[0].value.actions[0].job  contentNames.missing  got "swordsman". Nearest: carrier."
    `);
  });
});
