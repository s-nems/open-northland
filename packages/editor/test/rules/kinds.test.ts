import type { Rule } from '@open-northland/data/map-format';
import { describe, expect, it } from 'vitest';
import { GOAL_ROWS, RESULT_ROWS } from '../../src/rules/catalogue.js';
import { ruleKinds } from '../../src/rules/kinds.js';

const rule = (fields: Partial<Rule>): Rule => ({
  id: 'r1',
  active: true,
  visible: false,
  require: 'all',
  conditions: [],
  actions: [],
  ...fields,
});

describe("a rule's kinds", () => {
  it("are the picker's groups of its lines: what it waits for, and each group of what it does once", () => {
    const kinds = ruleKinds(
      rule({
        conditions: [{ op: 'PlayerDied', player: 2 }],
        actions: [
          { op: 'PlayCutscene', page: 'pg1', replay: false },
          { op: 'PlayCutscene', page: 'pg2', replay: false },
          { op: 'MissionWon', player: 0 },
        ],
      }),
    );
    expect(kinds).toEqual({
      trigger: GOAL_ROWS.PlayerDied.category,
      results: [RESULT_ROWS.PlayCutscene.category, RESULT_ROWS.MissionWon.category],
    });
  });

  it('name what a rule is about before the time or the rule it also waits for and switches', () => {
    const kinds = ruleKinds(
      rule({
        conditions: [
          { op: 'TimeGone', seconds: 60 },
          { op: 'PlayerDied', player: 2 },
        ],
        actions: [
          { op: 'ActivateMission', rule: 'r2' },
          { op: 'MissionWon', player: 0 },
        ],
      }),
    );
    expect(kinds).toEqual({ trigger: 'players', results: ['ending', 'flow'] });
    // A rule that waits for a time alone, or for nothing, is of the waiting group.
    expect(ruleKinds(rule({ conditions: [{ op: 'TimeGone', seconds: 60 }] })).trigger).toBe('flow');
    expect(ruleKinds(rule({})).trigger).toBe('flow');
  });

  it('leave out a line no table reads', () => {
    const raw = () => ({ op: 'raw' as const, tokens: ['Unknown', '1'] });
    const kinds = ruleKinds(rule({ conditions: [raw()], actions: [raw()] }));
    expect(kinds).toEqual({ trigger: null, results: [] });
  });
});
