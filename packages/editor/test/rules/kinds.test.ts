import type { Rule } from '@open-northland/map-format';
import { describe, expect, it } from 'vitest';
import { ruleKinds } from '../../src/rules/kinds.js';

const rule = (fields: Partial<Rule>): Rule => ({
  id: 'r1',
  active: true,
  require: 'all',
  conditions: [],
  actions: [],
  ...fields,
});

describe("a rule's kinds", () => {
  it('name what a rule is about before the time or the rule it also waits for and switches', () => {
    const kinds = ruleKinds(
      rule({
        conditions: [
          { kind: 'timePassed', seconds: 60 },
          { kind: 'seatDefeated', seat: 2 },
        ],
        actions: [
          { kind: 'switchOnRule', rule: 'r2' },
          { kind: 'winMatch', seat: 0 },
        ],
      }),
    );
    expect(kinds).toEqual({ trigger: 'players', results: ['ending', 'flow'] });
    // A rule that waits for a time alone, or for nothing, is of the waiting group.
    expect(ruleKinds(rule({ conditions: [{ kind: 'timePassed', seconds: 60 }] })).trigger).toBe('flow');
    expect(ruleKinds(rule({})).trigger).toBe('flow');
  });
});
