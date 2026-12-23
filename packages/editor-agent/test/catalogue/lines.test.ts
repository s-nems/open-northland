import { ActionLine, ConditionLine } from '@open-northland/map-format';
import { describe, expect, it } from 'vitest';
import { catalogueIndex } from '../../src/catalogue/index.js';
import { agentPorts } from '../support/agent-map.js';

const entries = catalogueIndex(agentPorts()).entries.map((item) => item.entry);
const section = (name: string) => entries.filter((entry) => entry.section === name);

describe('line kinds', () => {
  it('gives every kind an example the line schema takes as it is written', () => {
    for (const [name, schema] of [
      ['conditions', ConditionLine],
      ['actions', ActionLine],
    ] as const) {
      for (const entry of section(name)) {
        const example: unknown = JSON.parse(entry.example ?? 'null');
        const parsed = schema.safeParse(example);
        expect(parsed.success, `${entry.name}: ${entry.example}`).toBe(true);
        expect(parsed.data).toEqual(example);
        expect(Object.values(example as object)).not.toContain(null);
      }
    }
  });
});
