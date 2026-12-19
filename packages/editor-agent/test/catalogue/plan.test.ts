import { CONDITION_KINDS, TASK_KINDS } from '@open-northland/editor/players';
import { AiCondition, AiTask, ScriptDocument } from '@open-northland/map-format';
import { describe, expect, it } from 'vitest';
import { rulesScript } from '../../../editor/test/fixtures/rules.js';
import { catalogueIndex } from '../../src/catalogue/index.js';
import { PLAN_FIELD_TABLES, planFieldNames } from '../../src/catalogue/plan.js';
import { createAgentSession } from '../../src/session/index.js';
import { callTool } from '../../src/tools/index.js';
import { agentMapPort, agentModel, agentPorts } from '../support/agent-map.js';

const plan = catalogueIndex(agentPorts())
  .entries.map((item) => item.entry)
  .filter((entry) => entry.section === 'plan');
const kindsOf = (union: typeof AiCondition | typeof AiTask) =>
  union.options.map((option) => option.shape.kind.value).toSorted();

describe('plan entries', () => {
  it('has the seat plan and every condition and task kind of the format', () => {
    expect([...CONDITION_KINDS].toSorted()).toEqual(kindsOf(AiCondition));
    expect([...TASK_KINDS].toSorted()).toEqual(kindsOf(AiTask));
    expect(plan.map((entry) => entry.name)).toEqual(['seatPlan', ...CONDITION_KINDS, ...TASK_KINDS]);
  });

  it('types every field the format gives a plan row or a seat plan, and no other', () => {
    const names = planFieldNames();
    expect(Object.keys(PLAN_FIELD_TABLES.rows).toSorted()).toEqual([...names.rows].toSorted());
    expect(Object.keys(PLAN_FIELD_TABLES.seat).toSorted()).toEqual([...names.seat].toSorted());
  });

  it('writes every row example as the value of the op that adds it, which applies as written', async () => {
    const script = rulesScript();
    const signals = [...script.signals, { id: 'sg2' }];
    const counters = [{ id: 'ct1', start: 0 }];
    const route = {
      id: 'rt1',
      kind: 'route',
      nodes: [
        { hx: 10, hy: 12 },
        { hx: 20, hy: 22 },
      ],
    };
    const places = [...script.places, route];
    /** A condition an example's $name names, which the batch adds first. */
    const named = { op: 'add_condition', type: 'plan', id: 1, as: '$enemyNear', value: { kind: 'always' } };
    for (const entry of plan) {
      if (entry.name === 'seatPlan') continue;
      const example: Record<string, unknown> = JSON.parse(entry.example ?? 'null');
      const opened = agentPorts(
        agentMapPort(agentModel(ScriptDocument.parse({ ...script, signals, counters, places }))),
      );
      // A stock condition's example names a good and a build's a building, which the fixture's pack lacks.
      const goods = [String(example.good)];
      const buildings =
        example.houseType === undefined ? opened.content.names.buildings : [String(example.houseType)];
      const names = { ...opened.content.names, goods, buildings };
      const ports = { ...opened, content: { ...opened.content, names } };
      const condition = (CONDITION_KINDS as readonly string[]).includes(entry.name);
      expect(example, entry.name).not.toHaveProperty('id');
      const op = { op: condition ? 'add_condition' : 'add_task', type: 'plan', id: 1, value: example };
      const reply = await callTool(ports, createAgentSession(), 'apply_edits', {
        scope: 'main',
        note: entry.name,
        ops: [named, op],
      });
      expect(reply.isError, `${entry.name}: ${reply.text}`).toBe(false);
    }
  });

  it('marks the seat fields that take any other seat', () => {
    const someone = plan.find((entry) => entry.name === 'someoneInArea');
    const diedOut = plan.find((entry) => entry.name === 'seatDiedOut');
    expect(someone?.signature).toContain('seat: seat|"others"');
    expect(diedOut?.signature).toContain('seat: seat}');
  });
});
