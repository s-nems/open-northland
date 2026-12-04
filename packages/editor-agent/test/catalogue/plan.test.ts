import { CONDITION_KINDS, TASK_KINDS } from '@open-northland/editor/players';
import { AiCondition, AiTask } from '@open-northland/map-format';
import { describe, expect, it } from 'vitest';
import { catalogueIndex } from '../../src/catalogue/index.js';
import { PLAN_FIELD_TABLES, planFieldNames } from '../../src/catalogue/plan.js';
import { agentPorts } from '../support/agent-map.js';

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

  it('gives every row an example its schema takes', () => {
    for (const entry of plan) {
      if (entry.name === 'seatPlan') continue;
      const example: unknown = JSON.parse(entry.example ?? 'null');
      const schema = (CONDITION_KINDS as readonly string[]).includes(entry.name) ? AiCondition : AiTask;
      expect(schema.safeParse(example).success, `${entry.name}: ${entry.example}`).toBe(true);
    }
  });

  it('marks the seat fields that take any other seat', () => {
    const someone = plan.find((entry) => entry.name === 'someoneInArea');
    const diedOut = plan.find((entry) => entry.name === 'seatDiedOut');
    expect(someone?.signature).toContain('seat: seat|"others"');
    expect(diedOut?.signature).toContain('seat: seat}');
  });
});
