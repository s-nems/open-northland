import { planOf, seatControl, setTaskField } from '@open-northland/editor/players';
import { conditionRef, type ScriptDocument } from '@open-northland/map-format';
import { describe, expect, it } from 'vitest';
import { PEOPLE } from '../../../../../editor/test/fixtures/people.js';
import { rulesScript } from '../../../../../editor/test/fixtures/rules.js';
import { applyEdits } from '../../../../src/edits/index.js';
import { planEtag, readPlayers, settingEtag } from '../../../../src/players/index.js';
import type { MapPort } from '../../../../src/ports/index.js';
import { type AgentSession, createAgentSession } from '../../../../src/session/index.js';
import { agentMapPort, agentModel, agentPorts, type TestPorts } from '../../../support/agent-map.js';

/** Seat 1 of the fixture plays the vikings. */
const SEAT_ONE_PEOPLE = { people: PEOPLE, seatTribe: 'viking' };

const portsOf = () => agentPorts(agentMapPort(agentModel(rulesScript(), { subMaps: false })));

function mapOf(ports: TestPorts): MapPort {
  if (ports.open === null) throw new Error('test: no map is open');
  return ports.open;
}

const apply = (ports: TestPorts, ops: readonly object[], session: AgentSession = createAgentSession()) =>
  applyEdits(ports, session, { note: 'Plan', ops });

const controlOf = (script: ScriptDocument, seat: number) => {
  const entry = script.seats.find((each) => each.seat === seat);
  if (entry === undefined) throw new Error(`test: no seat ${seat}`);
  return seatControl(script, entry);
};

/** Seat 2 defends a1, and after 20 minutes with at least 10 soldiers turns on seat 0 and attacks a2. */
const FROM_NOTHING = [
  { op: 'add_condition', id: 2, as: '$t20', value: { kind: 'timeSinceStart', seconds: 1200 } },
  { op: 'add_condition', id: 2, as: '$army', value: { kind: 'soldierCount', seat: 2, count: 10 } },
  {
    op: 'add_condition',
    id: 2,
    as: '$go',
    value: { kind: 'combined', require: 'all', conditions: ['$t20', '$army'] },
  },
  {
    op: 'add_task',
    id: 2,
    value: { kind: 'defend', condition: 'always', area: 'a1', soldiers: { min: 2, max: 8 } },
  },
  { op: 'add_task', id: 2, value: { kind: 'setStance', condition: '$t20', to: 0, stance: 'enemy' } },
  {
    op: 'add_task',
    id: 2,
    value: { kind: 'attack', condition: '$go', area: 'a2', rally: 'p1', soldiers: { min: 10, max: 30 } },
  },
];

describe('apply_edits plan', () => {
  it('builds a plan from nothing in one batch, one undo step, and reads it back', async () => {
    const ports = portsOf();
    const map = mapOf(ports);
    expect(controlOf(map.model.main.script, 2)).toBe('computer');
    const reply = await apply(ports, FROM_NOTHING);
    expect(reply.isError).toBe(false);
    expect(reply.text).toContain('+ conditions[2] c2 combined:');
    expect(reply.text).toContain(
      "Seat 2 had no plan, so the computer played it alone; with this plan it reads as Map AI, as after the editor's first plan edit.",
    );
    const plan = planOf(map.model.main.script, 2);
    expect(plan?.conditions.map(conditionRef)).toEqual(['c0', 'c1', 'c2']);
    expect(plan?.conditions[2]).toEqual({
      kind: 'combined',
      id: 'c2',
      require: 'all',
      conditions: ['c0', 'c1'],
    });
    expect(plan?.tasks).toEqual([
      { kind: 'defend', weight: 10, condition: 'always', area: 'a1', soldiers: { min: 2, max: 8 } },
      { kind: 'setStance', condition: 'c0', to: 0, stance: 'enemy' },
      {
        kind: 'attack',
        weight: 10,
        condition: 'c2',
        area: 'a2',
        rally: 'p1',
        orders: 'attack',
        soldiers: { min: 10, max: 30 },
      },
    ]);
    expect(controlOf(map.model.main.script, 2)).toBe('mapAi');

    const read = await readPlayers(ports, createAgentSession(), { seat: 2 });
    expect(read.text).toContain('[2] attack: while c2:');

    expect(map.history.undo()?.name).toEqual({ key: 'rules.steps.agent', params: { note: 'Plan' } });
    expect(planOf(map.model.main.script, 2)).toBeUndefined();
    expect(map.history.undo()).toBeNull();
  });

  it('notes a defence that takes nobody and an attack on buildings of a seat the planner never fights', async () => {
    const reply = await apply(portsOf(), [
      { op: 'create', type: 'area', as: '$hq', value: { node: '4,3', range: 2 } },
      {
        op: 'add_task',
        id: 2,
        value: { kind: 'defend', condition: 'always', area: 'a1', soldiers: { min: 5, max: 0 } },
      },
      { op: 'add_task', id: 2, value: { kind: 'attack', condition: 'always', area: '$hq' } },
    ]);
    expect(reply.isError).toBe(false);
    expect(reply.text).toContain(
      'note: tasks[0] defends with min 5 and no max: a defence without a cap takes men only when its min is 0, so it takes nobody. Give it a max.',
    );
    expect(reply.text).toContain(
      'note: tasks[1] attacks a3, where seats 1 have buildings, but seat 2 holds no seat as enemy and no stance, plan task or rule makes one',
    );
  });

  it('confirms what each new or changed attack or defence aims at, on the map as the batch leaves it', async () => {
    const reply = await apply(portsOf(), [
      { op: 'create', type: 'area', as: '$hq', value: { node: '4,3', range: 2 } },
      { op: 'add_task', id: 2, value: { kind: 'attack', condition: 'always', area: '$hq' } },
      { op: 'set_task', id: 1, index: 0, expect: { kind: 'defend' }, set: { weight: 3 } },
    ]);

    expect(reply.isError, reply.text).toBe(false);
    const rows = reply.text.split('\n').filter((line) => line.trimStart().startsWith('+ tasks'));
    expect(rows).toEqual([
      '  + tasks[0] attack: all match: attack area=4, 3 (range 2 hexes) (a3) min=1 max=10 weight=10 rally=… stance=attack; its area holds at the start seat 1: headquarters u2; seat 2 holds seat 1 neutral at the start: nothing written makes it enemy, so its band fights nobody there.',
      '  + tasks[0] defend: while sg1: defend area=30, 32 (range 8 hexes) (a2) min=2 max=10 weight=3; its area holds no unit at the start',
    ]);
  });

  it('walks a patrol round a route the batch draws, by its $name, and refuses another place there', async () => {
    const ports = portsOf();
    const reply = await apply(ports, [
      { op: 'create', type: 'route', as: '$round', value: { nodes: ['0,0', '4,3', '5,1'] } },
      {
        op: 'add_task',
        id: 2,
        value: { kind: 'patrol', condition: 'always', route: '$round', pauseSeconds: 10 },
      },
    ]);
    expect(reply.isError, reply.text).toBe(false);
    expect(planOf(mapOf(ports).model.main.script, 2)?.tasks).toEqual([
      {
        kind: 'patrol',
        weight: 10,
        condition: 'always',
        soldiers: { min: 1, max: 10 },
        route: 'rt1',
        orders: 'attack',
        pauseSeconds: 10,
      },
    ]);
    expect(reply.text.split('\n').filter((line) => line.trimStart().startsWith('+ tasks'))).toEqual([
      '  + tasks[0] patrol: all match: patrol route=0, 0 to 5, 1 (rt1) min=1 max=10 weight=10 stance=attack pause=10 s',
    ]);

    const wrong = await apply(portsOf(), [
      { op: 'add_task', id: 2, value: { kind: 'patrol', condition: 'always', route: 'a1' } },
    ]);
    expect(wrong.text.split('\n').slice(2)).toEqual([
      'ops[0].value.route  wrongKind  got "a1", an area place; this takes a route place.',
    ]);
  });

  it('waits for a signal the same batch creates, by its $name, in a row op and in a replace', async () => {
    const ports = portsOf();
    const map = mapOf(ports);
    const rows = await apply(ports, [
      { op: 'create', type: 'signal', as: '$alarm', value: { label: 'Alarm' } },
      { op: 'add_condition', id: 2, as: '$raised', value: { kind: 'signalRaised', signal: '$alarm' } },
      { op: 'add_task', id: 2, value: { kind: 'disband', condition: '$raised' } },
    ]);
    expect(rows.isError, rows.text).toBe(false);
    const signal = map.model.main.script.signals.find((each) => each.label === 'Alarm');
    if (signal === undefined) throw new Error('test: the signal was not created');
    expect(planOf(map.model.main.script, 2)?.conditions).toEqual([
      { kind: 'signalRaised', signal: signal.id },
    ]);
    expect(planOf(map.model.main.script, 2)?.tasks.at(-1)).toMatchObject({ condition: signal.id });

    map.history.undo();
    const replaced = await apply(ports, [
      { op: 'create', type: 'signal', as: '$alarm', value: { label: 'Alarm' } },
      {
        op: 'replace',
        type: 'plan',
        id: 2,
        if_match: settingEtag(undefined),
        value: { conditions: [{ kind: 'signalRaised', signal: '$alarm' }], tasks: [] },
      },
    ]);
    expect(replaced.isError, replaced.text).toBe(false);
    expect(planOf(map.model.main.script, 2)?.conditions).toEqual([
      { kind: 'signalRaised', signal: signal.id },
    ]);
  });

  it('refuses a plan for a seat the computer does not run, as the editor offers it none', async () => {
    const ports = portsOf();
    const before = mapOf(ports).model.main.script;
    const reply = await apply(ports, [
      { op: 'add_task', id: 0, value: { kind: 'disband', condition: 'always' } },
    ]);
    expect(reply.text.split('\n').slice(2)).toEqual([
      "ops[0].id  planNotOffered  seat 0 is human: the computer does not run it, so the editor offers it no plan. The player sets its control to Computer or Map AI in the editor's Players stage first; apply_edits cannot change a seat's control.",
    ]);
    expect(mapOf(ports).model.main.script).toBe(before);
  });

  it('refuses a row op whose expect names no kind, which guards nothing', async () => {
    const reply = await apply(portsOf(), [
      { op: 'remove_task', id: 1, index: 0, expect: {} },
      { op: 'set_condition', id: 1, index: 0, expect: { signal: 'sg1' }, set: { raisedAtStart: true } },
    ]);
    expect(reply.text.split('\n').slice(2, 4)).toEqual([
      'ops[0].expect.kind  missingField  got nothing. expect names the row\'s kind: {"kind": ..., and any fields to check}.',
      'ops[1].expect.kind  missingField  got nothing. expect names the row\'s kind: {"kind": ..., and any fields to check}.',
    ]);
  });

  it('refuses to remove a condition a task names, and a row that is not what expect says', async () => {
    const reply = await apply(portsOf(), [
      { op: 'remove_condition', id: 1, index: 0, expect: { kind: 'signalRaised' } },
      { op: 'set_task', id: 1, index: 0, expect: { kind: 'attack' }, set: { weight: 3 } },
    ]);
    expect(reply.text.split('\n').slice(2)).toEqual([
      'ops[0].index  inUse  sg1 is named by tasks [0] defend. Point them at another condition with set_task or set_condition, or remove them, earlier in the batch.',
      'ops[1].expect.kind  lineMismatch  tasks[0] has kind "defend", not "attack". It is {"kind":"defend","weight":1,"condition":"sg1","area":"a2","soldiers":{"min":2,"max":10}}.',
      'Read search_catalogue concept "lineOps" (lineMismatch).',
    ]);
  });

  it('refuses a $name no earlier add_condition gives, a condition the plan does not hold and an id', async () => {
    const reply = await apply(portsOf(), [
      { op: 'add_task', id: 1, value: { kind: 'disband', condition: '$later' } },
      { op: 'add_condition', id: 1, as: '$later', value: { kind: 'timeSinceStart', seconds: 60 } },
      { op: 'set_task', id: 1, index: 0, expect: { kind: 'defend' }, set: { condition: 'c40' } },
      { op: 'add_condition', id: 1, value: { kind: 'always', id: 'c7' } },
    ]);
    expect(reply.text).toContain(
      'ops[0].value.condition  unknownCondition  got "$later". No add_condition before this op gives it, nor a signal create a condition of the plan waits for; an add_condition with "as" comes first in the batch.',
    );
    expect(reply.text).toContain('ops[2].set.condition  unknownCondition  got "c40".');
    expect(reply.text).toContain(
      "ops[3].value.id  serverAssigned  A condition's id is the server's to assign",
    );
  });

  it('writes a whole plan whose references name its conditions by id and its signal conditions by signal', async () => {
    const ports = portsOf();
    const map = mapOf(ports);
    const conditions = [
      { kind: 'signalRaised', signal: 'sg1' },
      { kind: 'timeSinceStart', id: 'c4', seconds: 60 },
      { kind: 'combined', id: 'c5', require: 'any', conditions: ['sg1', 'c4'] },
    ];
    const tasks = [{ kind: 'disband', condition: 'c5' }];
    const value = { conditions, tasks };
    const twice = { conditions: [...conditions, { kind: 'always', id: 'c1' }], tasks };
    const read = await readPlayers(ports, createAgentSession(), { seat: 1, detail: 'full' });
    const etag = /plan of seat 1 \| etag (\w+)/.exec(read.text)?.[1];
    const clash = await apply(ports, [
      { op: 'replace', type: 'plan', id: '1', if_match: etag, value: twice },
    ]);
    expect(clash.text).toContain(
      'ops[0].value.conditions[3]  slotTaken  slot 1 is held by an earlier condition',
    );
    const replaced = await apply(ports, [{ op: 'replace', type: 'plan', id: '1', if_match: etag, value }]);
    expect(replaced.isError, replaced.text).toBe(false);
    expect(planOf(map.model.main.script, 1)?.conditions.map(conditionRef)).toEqual(['sg1', 'c4', 'c5']);
    expect(planOf(map.model.main.script, 1)?.tasks).toEqual([{ kind: 'disband', condition: 'c5' }]);
  });

  it('records no undo step for a plan written as it stands, whole or by a row', async () => {
    const ports = portsOf();
    const map = mapOf(ports);
    const plan = planOf(map.model.main.script, 1);
    if (plan === undefined) throw new Error('test: seat 1 has no plan');
    const { seat: _, ...value } = plan;
    const [defence] = plan.tasks;
    if (defence?.kind !== 'defend') throw new Error('test: seat 1 does not defend first');
    const state = map.history.state;

    const replies = [
      await apply(ports, [{ op: 'replace', type: 'plan', id: '1', if_match: planEtag(plan), value }]),
      await apply(ports, [
        {
          op: 'set_task',
          id: 1,
          index: 0,
          expect: { kind: 'defend' },
          set: { weight: defence.weight },
        },
      ]),
    ];

    for (const reply of replies)
      expect(reply.text).toContain('nothing changed, so no undo step was recorded');
    expect(map.history.state).toBe(state);
  });

  it('switches a flag on and off again, the format holding it only while it is on', async () => {
    const ports = portsOf();
    const map = mapOf(ports);
    const flag = (raisedAtStart: boolean) => ({
      op: 'set_condition',
      id: 1,
      index: 0,
      expect: { kind: 'signalRaised' },
      set: { raisedAtStart },
    });
    const on = await apply(ports, [flag(true)]);
    expect(on.isError, on.text).toBe(false);
    expect(planOf(map.model.main.script, 1)?.conditions[0]).toEqual({
      kind: 'signalRaised',
      signal: 'sg1',
      raisedAtStart: true,
    });
    const off = await apply(ports, [flag(false)]);
    expect(off.isError, off.text).toBe(false);
    expect(planOf(map.model.main.script, 1)?.conditions[0]).toEqual({ kind: 'signalRaised', signal: 'sg1' });
  });

  it('moves a condition holding a new signal slot, its $name following, and refuses a signal waited for', async () => {
    const ports = portsOf();
    const map = mapOf(ports);
    const moved = await apply(ports, [
      { op: 'create', type: 'signal', as: '$alarm', value: { label: 'Alarm' } },
      { op: 'add_condition', id: 1, as: '$t', value: { kind: 'timeSinceStart', seconds: 60 } },
      {
        op: 'set_condition',
        id: 1,
        index: 0,
        expect: { kind: 'signalRaised' },
        set: { signal: '$alarm' },
      },
      { op: 'add_task', id: 1, value: { kind: 'disband', condition: '$t' } },
    ]);
    expect(moved.isError, moved.text).toBe(false);
    const plan = planOf(map.model.main.script, 1);
    expect(plan?.conditions.map(conditionRef)).toEqual(['sg0', 'c1']);
    expect(plan?.tasks.at(-1)).toEqual({ kind: 'disband', condition: 'c1' });

    const twice = await apply(ports, [
      { op: 'create', type: 'signal', as: '$gate', value: { label: 'Gate' } },
      { op: 'add_condition', id: 1, value: { kind: 'signalRaised', signal: '$gate' } },
      {
        op: 'set_condition',
        id: 1,
        index: 0,
        expect: { kind: 'signalRaised' },
        set: { signal: '$gate' },
      },
    ]);
    expect(twice.text).toContain(
      'ops[2].set.signal  slotTaken  conditions[2] waits for sg2 already; one condition of a plan waits for a signal.',
    );
  });

  it("keeps a spawn task's figure without a tribe for the seat's own people, and refuses a name the pack lacks", async () => {
    const ports = portsOf();
    const map = mapOf(ports);
    const spawn = {
      kind: 'spawnPeople',
      condition: 'always',
      figure: { profession: 'carrier' },
      point: 'p1',
      into: 'none',
      count: 3,
    };
    const added = await apply(ports, [{ op: 'add_task', id: 1, value: spawn }]);
    expect(added.isError, added.text).toBe(false);
    expect(planOf(map.model.main.script, 1)?.tasks.at(-1)).toMatchObject({
      figure: { profession: 'carrier' },
    });
    expect(planOf(map.model.main.script, 1)?.tasks.at(-1)).not.toHaveProperty('figure.tribe');
    const typo = { ...spawn, figure: { profession: 'carier' } };
    const refused = await apply(ports, [{ op: 'add_task', id: 1, value: typo }]);
    expect(refused.text).toContain(
      'ops[0].value.figure.profession  contentNames.missing  got "carier". Nearest: carrier',
    );

    const read = await readPlayers(ports, createAgentSession(), { seat: 1, detail: 'full' });
    const etag = /plan of seat 1 \| etag (\w+)/.exec(read.text)?.[1];
    const stored = planOf(map.model.main.script, 1);
    if (etag === undefined || stored === undefined) throw new Error('test: seat 1 has a plan');
    const { seat: _, ...value } = { ...stored, tasks: [...stored.tasks, spawn] };
    const replaced = await apply(ports, [{ op: 'replace', type: 'plan', id: '1', if_match: etag, value }]);

    expect(replaced.isError, replaced.text).toBe(false);
    expect(planOf(map.model.main.script, 1)?.tasks.at(-1)).toEqual({ ...spawn });
  });

  it("replaces a seat's plan whole with its etag, and reports the player's later edit of it in the header", async () => {
    const ports = portsOf();
    const map = mapOf(ports);
    const session = createAgentSession();
    const read = await readPlayers(ports, session, { seat: 1, detail: 'full' });
    const etag = /plan of seat 1 \| etag (\w+)/.exec(read.text)?.[1];
    const stored = planOf(map.model.main.script, 1);
    if (etag === undefined || stored === undefined) throw new Error('test: seat 1 has a plan');
    const { seat: _, ...value } = { ...stored, tasks: stored.tasks.slice(0, 1) };
    const replaced = await apply(
      ports,
      [{ op: 'replace', type: 'plan', id: '1', if_match: etag, value }],
      session,
    );
    expect(replaced.isError).toBe(false);
    expect(planOf(map.model.main.script, 1)?.tasks).toHaveLength(1);

    const quiet = await readPlayers(ports, session, {});
    expect(quiet.text.split('\n')[0]).toBe('map "Dolina" | scope main | rev 1');
    const plan = planOf(map.model.main.script, 1);
    if (plan === undefined) throw new Error('test: seat 1 keeps its plan');
    const script = map.model.main.script;
    const edited = setTaskField(plan, 0, 'weight', 4, SEAT_ONE_PEOPLE);
    map.model.setDocument(
      null,
      'script',
      { ...script, computer: script.computer.map((row) => (row.seat === 1 ? edited : row)) },
      ['seats'],
    );
    const told = await readPlayers(ports, session, {});
    expect(told.text.split('\n')[0]).toContain('1 player edit since your last call: seat 1 plan');
  });
});
