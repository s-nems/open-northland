import { openMapModel } from '@open-northland/editor/model';
import { type Rule, ScriptDocument } from '@open-northland/map-format';
import { describe, expect, it } from 'vitest';
import { openedFixture, SUB_MAP } from '../../../editor/test/fixtures/map.js';
import { rulesScript } from '../../../editor/test/fixtures/rules.js';
import { readScript } from '../../src/reads/script.js';
import { createAgentSession } from '../../src/session/index.js';
import { agentMapPort, agentPorts } from '../support/agent-map.js';

const always = [{ kind: 'always' }] as const;

/** Every edge kind a flow draws, a loop, a dead end, a divider, a rule a never condition blocks, an
 *  objective nothing shows and a sub-map. */
const MAIN_RULES: readonly Rule[] = [
  {
    id: 'r1',
    label: 'Start',
    active: true,
    require: 'all',
    conditions: [...always],
    actions: [
      { kind: 'showPage', page: 'pg1', current: false },
      { kind: 'setRuleVisible', rule: 'r4', visible: true },
      { kind: 'switchOnRule', rule: 'r2' },
    ],
  },
  {
    id: 'r2',
    label: 'Arrive',
    require: 'all',
    conditions: [{ kind: 'groupInArea', group: 'gp200', area: 'a1' }],
    actions: [
      { kind: 'openTribute', tribute: 'tr1', from: 0, to: 1, text: 't1' },
      { kind: 'setSignal', seat: 1, signal: 'sg1', raised: true },
      { kind: 'switchOnRule', rule: 'r3' },
      { kind: 'switchOnRule', rule: 'r6' },
    ],
  },
  {
    id: 'r3',
    label: 'Paid',
    require: 'all',
    conditions: [{ kind: 'tributePaid', tribute: 'tr1' }],
    actions: [
      { kind: 'travelToMap', map: SUB_MAP },
      { kind: 'switchOnRule', rule: 'r2' },
    ],
  },
  {
    id: 'r4',
    active: true,
    objective: 't1',
    require: 'all',
    conditions: [{ kind: 'ruleLastHeld', rule: 'r3' }],
    actions: [{ kind: 'winMatch', seat: 0 }],
  },
  {
    id: 'r5',
    label: 'Forgotten',
    require: 'all',
    conditions: [...always],
    actions: [
      { kind: 'loseMatch', seat: 0 },
      { kind: 'switchOffAllRules' },
      { kind: 'switchOnRule', rule: 'r7' },
    ],
  },
  {
    id: 'r6',
    require: 'all',
    conditions: [{ kind: 'timePassed', seconds: 30 }],
    actions: [
      { kind: 'switchOffRule', rule: 'r2' },
      {
        kind: 'spawnPeople',
        seat: 1,
        tribe: 'viking',
        job: 'carrier',
        point: 'p1',
        into: 'none',
        behavior: [],
        count: 2,
      },
      { kind: 'endMap' },
    ],
  },
  {
    id: 'r7',
    label: 'Hidden goal',
    objective: 't1',
    require: 'all',
    conditions: [{ kind: 'seatDefeated', seat: 2 }],
    actions: [],
  },
  { id: 'r8', label: '--- End ---', require: 'all', conditions: [{ kind: 'never' }], actions: [] },
  {
    id: 'r9',
    label: 'Blocked',
    active: true,
    require: 'all',
    conditions: [{ kind: 'never' }, { kind: 'seatDefeated', seat: 2 }],
    actions: [{ kind: 'winMatch', seat: 0 }],
  },
];

const SUB_RULES: readonly Rule[] = [
  {
    id: 'r1',
    label: 'Way out',
    active: true,
    require: 'all',
    conditions: [{ kind: 'timePassed', seconds: 10 }],
    actions: [{ kind: 'returnToMainMap' }],
  },
];

function flowPorts() {
  const { map } = openedFixture();
  const main = rulesScript();
  const mainScript = ScriptDocument.parse({
    ...main,
    folders: [{ id: 'f1', label: 'Quest', rules: MAIN_RULES }],
  });
  const sub = map.subMaps.get(SUB_MAP);
  if (sub === undefined) throw new Error('the fixture has its sub-map');
  const subScript = ScriptDocument.parse({ ...sub.script, folders: [{ id: 'f1', rules: SUB_RULES }] });
  const model = openMapModel({
    ...map,
    main: { ...map.main, script: mainScript },
    subMaps: new Map([[SUB_MAP, { ...sub, script: subScript }]]),
  });
  return agentPorts(agentMapPort(model));
}

const read = (args: Readonly<Record<string, unknown>>) =>
  readScript(flowPorts(), createAgentSession(), { detail: 'flow', ...args });

describe('read_script detail "flow"', () => {
  it('draws the chains from the entry points, each rule once, then the dead ends', () => {
    const reply = read({ scope: 'main' });
    expect(reply.isError).toBe(false);
    expect(reply.text).toMatchInlineSnapshot(`
      "map "Dolina" | scope main | rev 0
      Each line: rule [state] trigger: its other actions -> what it chains (on: switches on, off: switches off, shows/hides: an objective). A rule indented under another is one it switches on.
      On at the start (entry points):
      main:r1 "Start" [on] at start -> page main:pg1 "Strona 1", shows main:r4, on main:r2
        main:r2 "Arrive" [off] when groupInArea -> opens tribute main:tr1 (paid: main:r3), signal main:sg1 to seat 1's plan, on main:r3, on main:r6
          main:r3 "Paid" [off] when tributePaid main:tr1 -> enters s1 (runs s1:r1), on main:r2 "Arrive" (loop back), watched by main:r4
          main:r6 [off] when timePassed: spawnPeople -> off main:r2 "Arrive", ends the map
      main:r4 [on, hidden, objective main:t1 "Witaj"] when ruleLastHeld main:r3 -> wins seat 0
      main:r9 "Blocked" [on] never fires, though judging seatDefeated -> wins seat 0
      Switched on only by rules not on the chains above:
      main:r7 "Hidden goal" [off, hidden, objective main:t1 "Witaj"] when seatDefeated: nothing (switched on by main:r5)
      Dead ends: off at the start and no rule switches them on, so they never fire:
      main:r5 "Forgotten", and 1 divider
      Objectives never shown: hidden at the start and no setRuleVisible shows them:
      main:r7 "Hidden goal""
    `);
  });

  it('starts at the rules ids names and follows only what they switch on', () => {
    expect(read({ scope: 'main', ids: ['r3'] }).text).toMatchInlineSnapshot(`
      "map "Dolina" | scope main | rev 0
      Each line: rule [state] trigger: its other actions -> what it chains (on: switches on, off: switches off, shows/hides: an objective). A rule indented under another is one it switches on.
      From the rules asked:
      main:r3 "Paid" [off] when tributePaid main:tr1 -> enters s1 (runs s1:r1), on main:r2, watched by main:r4
        main:r2 "Arrive" [off] when groupInArea -> opens tribute main:tr1 (paid: main:r3), signal main:sg1 to seat 1's plan, on main:r3 "Paid" (loop back), on main:r6
          main:r6 [off] when timePassed: spawnPeople -> off main:r2 "Arrive", ends the map"
    `);
  });

  it('expands only the rules a filter keeps, naming the others it reaches', () => {
    expect(read({ scope: 'main', state: { active: false } }).text).toMatchInlineSnapshot(`
      "map "Dolina" | scope main | rev 0
      Each line: rule [state] trigger: its other actions -> what it chains (on: switches on, off: switches off, shows/hides: an objective). A rule indented under another is one it switches on.
      Switched on only by rules not on the chains above:
      main:r2 "Arrive" [off] when groupInArea -> opens tribute main:tr1 (paid: main:r3), signal main:sg1 to seat 1's plan, on main:r3, on main:r6 (switched on by main:r1, main:r3)
        main:r3 "Paid" [off] when tributePaid main:tr1 -> enters s1 (runs s1:r1), on main:r2 "Arrive" (loop back), watched by main:r4
        main:r6 [off] when timePassed: spawnPeople -> off main:r2 "Arrive", ends the map
      main:r7 "Hidden goal" [off, hidden, objective main:t1 "Witaj"] when seatDefeated: nothing (switched on by main:r5)
      Dead ends: off at the start and no rule switches them on, so they never fire:
      main:r5 "Forgotten", and 1 divider
      Objectives never shown: hidden at the start and no setRuleVisible shows them:
      main:r7 "Hidden goal""
    `);
  });

  it('says how a sub-map is entered and that its return goes back to main', () => {
    expect(read({ scope: SUB_MAP }).text).toMatchInlineSnapshot(`
      "map "Dolina" | scope s1 | rev 0
      Each line: rule [state] trigger: its other actions -> what it chains (on: switches on, off: switches off, shows/hides: an objective). A rule indented under another is one it switches on.
      Sub-map s1: entered by main:r3 "Paid"; its rules on at the start run on entry, and returnToMainMap goes back to main.
      On at the start (entry points):
      s1:r1 "Way out" [on] when timePassed -> returns to main"
    `);
  });

  it('says how to read a flow in the first flow answer of a session only', () => {
    const ports = flowPorts();
    const session = createAgentSession();
    const legend = /^Each line: rule \[state\] trigger/m;
    expect(readScript(ports, session, { detail: 'flow' }).text).toMatch(legend);
    expect(readScript(ports, session, { detail: 'flow', ids: ['r2'] }).text).not.toMatch(legend);
  });

  it('refuses the filters a flow cannot print', () => {
    const reply = read({ scope: 'main', similar_to: 'r1' });
    expect(reply.isError).toBe(true);
    expect(reply.text).toContain('badArgument  detail "flow" takes no similar_to');
  });
});
