import { openMapModel } from '@open-northland/editor/model';
import { type ActionLine, type Rule, type RuleId, ScriptDocument } from '@open-northland/map-format';
import { describe, expect, it } from 'vitest';
import { openedFixture, SUB_MAP } from '../../../editor/test/fixtures/map.js';
import { rulesScript } from '../../../editor/test/fixtures/rules.js';
import { DEFAULT_RESPONSE_CHARS } from '../../src/budget/index.js';
import { getProblems } from '../../src/reads/problems.js';
import { readScript } from '../../src/reads/script.js';
import { createAgentSession } from '../../src/session/index.js';
import { agentMapPort, agentModel, agentPorts } from '../support/agent-map.js';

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
        figure: { profession: 'carrier' },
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
      Each line: rule [state] trigger: its other actions -> what it chains (on: switches on, runs actions of: runs that rule's actions in place, off: switches off, shows/hides: an objective). A rule indented under another is one it switches on or whose actions it runs.
      On at the start (entry points):
      main:r1 "Start" [on] at start -> page main:pg1 "Strona 1", shows main:r4, on main:r2
        main:r2 "Arrive" [off] when groupInArea -> opens tribute main:tr1 (paid: main:r3), signal main:sg1 to seat 1's plan, on main:r3, on main:r6
          main:r3 "Paid" [off] when tributePaid main:tr1 -> enters s1 (runs s1:r1), on main:r2 "Arrive" (loop back), watched by main:r4
          main:r6 [off] when timePassed: spawnPeople -> off main:r2 "Arrive", ends the map
      main:r4 [on, hidden, objective main:t1 "Witaj"] when ruleLastHeld main:r3 -> wins seat 0
      main:r9 "Blocked" [on] never fires, though judging seatDefeated: winMatch
      Dead ends: off at the start and no rule switches them on, so they never fire:
      main:r5 "Forgotten", and 1 divider
      Switched on or run only by themselves or by rules that never fire, so their actions never run:
      main:r7 "Hidden goal" (switched on by main:r5)
      Objectives never shown: hidden at the start and no setRuleVisible shows them:
      main:r7 "Hidden goal""
    `);
  });

  it('starts at the rules ids names and follows only what they switch on', () => {
    expect(read({ scope: 'main', ids: ['r3'] }).text).toMatchInlineSnapshot(`
      "map "Dolina" | scope main | rev 0
      Each line: rule [state] trigger: its other actions -> what it chains (on: switches on, runs actions of: runs that rule's actions in place, off: switches off, shows/hides: an objective). A rule indented under another is one it switches on or whose actions it runs.
      From the rules asked:
      main:r3 "Paid" [off] when tributePaid main:tr1 -> enters s1 (runs s1:r1), on main:r2, watched by main:r4
        main:r2 "Arrive" [off] when groupInArea -> opens tribute main:tr1 (paid: main:r3), signal main:sg1 to seat 1's plan, on main:r3 "Paid" (loop back), on main:r6
          main:r6 [off] when timePassed: spawnPeople -> off main:r2 "Arrive", ends the map"
    `);
  });

  it('expands only the rules a filter keeps, naming the others it reaches', () => {
    expect(read({ scope: 'main', state: { active: false } }).text).toMatchInlineSnapshot(`
      "map "Dolina" | scope main | rev 0
      Each line: rule [state] trigger: its other actions -> what it chains (on: switches on, runs actions of: runs that rule's actions in place, off: switches off, shows/hides: an objective). A rule indented under another is one it switches on or whose actions it runs.
      Switched on or run only by rules not on the chains above:
      main:r2 "Arrive" [off] when groupInArea -> opens tribute main:tr1 (paid: main:r3), signal main:sg1 to seat 1's plan, on main:r3, on main:r6 (switched on by main:r1, main:r3)
        main:r3 "Paid" [off] when tributePaid main:tr1 -> enters s1 (runs s1:r1), on main:r2 "Arrive" (loop back), watched by main:r4
        main:r6 [off] when timePassed: spawnPeople -> off main:r2 "Arrive", ends the map
      Dead ends: off at the start and no rule switches them on, so they never fire:
      main:r5 "Forgotten", and 1 divider
      Switched on or run only by themselves or by rules that never fire, so their actions never run:
      main:r7 "Hidden goal" (switched on by main:r5)
      Objectives never shown: hidden at the start and no setRuleVisible shows them:
      main:r7 "Hidden goal""
    `);
  });

  it('says how a sub-map is entered and that its return goes back to main', () => {
    expect(read({ scope: SUB_MAP }).text).toMatchInlineSnapshot(`
      "map "Dolina" | scope s1 | rev 0
      Each line: rule [state] trigger: its other actions -> what it chains (on: switches on, runs actions of: runs that rule's actions in place, off: switches off, shows/hides: an objective). A rule indented under another is one it switches on or whose actions it runs.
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

  it('chains only rules that fire, as their sentences and get_problems read them', async () => {
    const win = [{ kind: 'winMatch', seat: 0 }] as const;
    const on = (rule: RuleId): ActionLine[] => [{ kind: 'switchOnRule', rule }];
    const rules: readonly Rule[] = [
      {
        id: 'r1',
        label: 'Skipped',
        active: true,
        skip: true,
        require: 'all',
        conditions: [],
        actions: on('r2'),
      },
      { id: 'r2', label: 'BySkipped', require: 'all', conditions: [], actions: [...win] },
      { id: 'r3', label: 'Itself', require: 'all', conditions: [], actions: on('r3') },
      { id: 'r4', label: 'AnyOfNone', active: true, require: 'any', conditions: [], actions: on('r12') },
      { id: 'r5', label: 'NoneOfNone', active: true, require: 'none', conditions: [], actions: [...win] },
      {
        id: 'r6',
        label: 'NoneAlways',
        active: true,
        require: 'none',
        conditions: [...always],
        actions: [...win],
      },
      {
        id: 'r7',
        label: 'AnyAlways',
        active: true,
        require: 'any',
        conditions: [{ kind: 'timePassed', seconds: 30 }, ...always],
        actions: [...win],
      },
      { id: 'r8', label: 'Dead', require: 'all', conditions: [], actions: on('r9') },
      { id: 'r9', label: 'ByDead', require: 'all', conditions: [], actions: on('r10') },
      { id: 'r10', label: 'ByDead2', require: 'all', conditions: [], actions: [...win] },
      {
        id: 'r11',
        label: 'Asked',
        require: 'all',
        conditions: [{ kind: 'seatDefeated', seat: 2 }],
        actions: [],
      },
      {
        id: 'r12',
        label: 'Asker',
        active: true,
        require: 'all',
        conditions: [{ kind: 'ruleHolds', rule: 'r11' }],
        actions: [...on('r12'), ...win],
      },
    ];
    const script = ScriptDocument.parse({ ...rulesScript(), folders: [{ id: 'f1', rules }] });
    const ports = agentPorts(agentMapPort(agentModel(script)));
    const flow = readScript(ports, createAgentSession(), { scope: 'main', detail: 'flow' }).text;
    expect(flow).toMatchInlineSnapshot(`
      "map "Dolina" | scope main | rev 0
      Each line: rule [state] trigger: its other actions -> what it chains (on: switches on, runs actions of: runs that rule's actions in place, off: switches off, shows/hides: an objective). A rule indented under another is one it switches on or whose actions it runs.
      On at the start (entry points):
      main:r5 "NoneOfNone" [on] at start -> wins seat 0
      main:r7 "AnyAlways" [on] at start -> wins seat 0
      main:r1 "Skipped" [on, skip] never fires (skip): switchOnRule
      main:r4 "AnyOfNone" [on] never fires: switchOnRule
      main:r6 "NoneAlways" [on] never fires: winMatch
      main:r12 "Asker" [on] when ruleHolds main:r11 -> on main:r12 "Asker" (loop back), wins seat 0
      Dead ends: off at the start and no rule switches them on, so they never fire:
      main:r8 "Dead"
      Switched on or run only by themselves or by rules that never fire, so their actions never run:
      main:r2 "BySkipped" (switched on by main:r1), main:r3 "Itself" (switched on by itself), main:r9 "ByDead" (switched on by main:r8), main:r10 "ByDead2" (switched on by main:r9)
      Never fire, without actions; other rules ask whether their conditions hold:
      main:r11 "Asked" (asked by main:r12)"
    `);
    const problems = (await getProblems(ports, createAgentSession(), { scope: 'main' })).text.split('\n');
    const row = problems.findIndex((line) => line.includes('rules.neverSwitchedOn'));
    const findings = problems.slice(row + 1);
    const neverSwitched = findings
      .slice(
        0,
        findings.findIndex((line) => !line.startsWith('  - ')),
      )
      .flatMap((line) => /^ {2}- (main:r\d+);/.exec(line)?.[1] ?? []);
    expect(neverSwitched).toEqual(['main:r2', 'main:r3', 'main:r8']);
    const never = flow.slice(flow.indexOf('Dead ends:'));
    for (const id of neverSwitched) expect(never).toContain(`${id} "`);
  });

  it('chains the rules a random switch-on draws among, as it chains a switch-on', () => {
    const win = [{ kind: 'winMatch', seat: 0 }] as const;
    const rules: readonly Rule[] = [
      {
        id: 'r1',
        label: 'Draw',
        active: true,
        require: 'all',
        conditions: [],
        actions: [{ kind: 'switchOnRandomRules', rules: ['r2', 'r3'], count: 1 }],
      },
      { id: 'r2', label: 'Storm', require: 'all', conditions: [], actions: [...win] },
      { id: 'r3', label: 'Calm', require: 'all', conditions: [], actions: [...win] },
    ];
    const script = ScriptDocument.parse({ ...rulesScript(), folders: [{ id: 'f1', rules }] });
    const ports = agentPorts(agentMapPort(agentModel(script)));
    const flow = readScript(ports, createAgentSession(), { scope: 'main', detail: 'flow' }).text;
    expect(flow).toContain('main:r1 "Draw" [on] at start -> on 1 drawn of main:r2, main:r3');
    expect(flow).toContain('\n  main:r2 "Storm" [off] once switched on');
    expect(flow).toContain('\n  main:r3 "Calm" [off] once switched on');
    expect(flow).not.toContain('Dead ends:');
  });

  it('chains a rule whose actions another rule runs, and names who runs a dead one', () => {
    const lose = [{ kind: 'loseMatch', seat: 0 }] as const;
    const rules: readonly Rule[] = [
      {
        id: 'r1',
        label: 'Fall',
        active: true,
        require: 'all',
        conditions: [],
        actions: [{ kind: 'runRuleActions', rule: 'r2' }],
      },
      {
        id: 'r2',
        label: 'Defeat',
        require: 'all',
        conditions: [{ kind: 'never' }],
        actions: [...lose, { kind: 'switchOnRule', rule: 'r5' }],
      },
      {
        id: 'r3',
        require: 'all',
        conditions: [{ kind: 'never' }],
        actions: [{ kind: 'runRuleActions', rule: 'r4' }],
      },
      { id: 'r4', label: 'Unused', require: 'all', conditions: [], actions: [...lose] },
      { id: 'r5', label: 'After', require: 'all', conditions: [], actions: [...lose] },
    ];
    const script = ScriptDocument.parse({ ...rulesScript(), folders: [{ id: 'f1', rules }] });
    const ports = agentPorts(agentMapPort(agentModel(script)));
    const flow = readScript(ports, createAgentSession(), { scope: 'main', detail: 'flow' }).text;
    expect(flow).toContain('main:r1 "Fall" [on] at start -> runs actions of main:r2');
    // Its own conditions never hold, but a run judges none of them: what it switches on still comes.
    expect(flow).toContain('\n  main:r2 "Defeat" [off]');
    expect(flow).toContain('on main:r5');
    expect(flow).toContain('\n    main:r5 "After" [off]');
    expect(flow).toContain('main:r4 "Unused" (actions run by main:r3)');
  });

  it('runs nothing from a skipped rule', () => {
    const rules: readonly Rule[] = [
      {
        id: 'r1',
        label: 'Blocked',
        active: true,
        require: 'all',
        conditions: [{ kind: 'never' }],
        actions: [{ kind: 'switchOnRule', rule: 'r2' }],
      },
      { id: 'r2', label: 'Later', require: 'all', conditions: [], actions: [{ kind: 'winMatch', seat: 0 }] },
      {
        id: 'r9',
        skip: true,
        require: 'all',
        conditions: [],
        actions: [{ kind: 'runRuleActions', rule: 'r1' }],
      },
    ];
    const script = ScriptDocument.parse({ ...rulesScript(), folders: [{ id: 'f1', rules }] });
    const ports = agentPorts(agentMapPort(agentModel(script)));
    const flow = readScript(ports, createAgentSession(), { scope: 'main', detail: 'flow' }).text;
    expect(flow).not.toContain('on main:r2');
    expect(flow).not.toContain('\n  main:r2');
  });

  it("roots the rules a seat's plan switches on, saying so, instead of calling them dead ends", () => {
    const rules: readonly Rule[] = [
      { id: 'r1', label: 'Start', active: true, require: 'all', conditions: [], actions: [] },
      {
        id: 'r2',
        label: 'Revenge',
        require: 'all',
        conditions: [],
        actions: [{ kind: 'switchOnRule', rule: 'r3' }],
      },
      {
        id: 'r3',
        label: 'Aftermath',
        require: 'all',
        conditions: [],
        actions: [{ kind: 'winMatch', seat: 0 }],
      },
    ];
    const tasks = [{ kind: 'switchOnRule', condition: 'always', rule: 'r2' }];
    const script = ScriptDocument.parse({
      ...rulesScript(),
      folders: [{ id: 'f1', rules }],
      computer: [{ seat: 1, conditions: [], tasks }],
    });
    const ports = agentPorts(agentMapPort(agentModel(script)));
    const flow = readScript(ports, createAgentSession(), { scope: 'main', detail: 'flow' }).text;
    expect(flow.split('\n').slice(4)).toEqual([
      "Switched on by a seat's computer plan:",
      `main:r2 "Revenge" [off] once switched on -> on main:r3 (switched on by seat 1's plan)`,
      '  main:r3 "Aftermath" [off] once switched on -> wins seat 0',
    ]);
  });

  it('pages a chain longer than a page a rule at a time, every rule reachable', () => {
    const count = 400;
    const label = 'x'.repeat(100);
    const chain: Rule[] = Array.from({ length: count }, (_, at) => ({
      id: `r${at + 1}`,
      label,
      ...(at === 0 ? { active: true } : {}),
      require: 'all',
      conditions: [],
      actions: at + 1 < count ? [{ kind: 'switchOnRule', rule: `r${at + 2}` }] : [],
    }));
    const script = ScriptDocument.parse({ ...rulesScript(), folders: [{ id: 'f1', rules: chain }] });
    const ports = agentPorts(agentMapPort(agentModel(script)));
    const session = createAgentSession();
    const seen = new Set<string>();
    let cursor: string | undefined;
    let pages = 0;
    do {
      const { text } = readScript(ports, session, {
        scope: 'main',
        detail: 'flow',
        ...(cursor === undefined ? {} : { cursor }),
      });
      expect(text.length).toBeLessThanOrEqual(DEFAULT_RESPONSE_CHARS);
      for (const line of text.split('\n')) {
        const id = /^ *(main:r\d+) "/.exec(line)?.[1];
        if (id !== undefined) seen.add(id);
      }
      cursor = /Call again with cursor "([^"]+)"/.exec(text)?.[1];
      pages++;
    } while (cursor !== undefined);
    expect(pages).toBeGreaterThan(1);
    expect(seen.size).toBe(count);
  });

  it('refuses the filters a flow cannot print', () => {
    const reply = read({ scope: 'main', similar_to: 'r1' });
    expect(reply.isError).toBe(true);
    expect(reply.text).toContain('badArgument  detail "flow" takes no similar_to');
  });
});
