import { describe, expect, it } from 'vitest';
import { catalogueIndex } from '../../src/catalogue/index.js';
import { APPLY_EDITS_NAME, EXAMPLE_BATCH } from '../../src/edits/index.js';
import { MAX_DESCRIPTION_CHARS } from '../../src/reads/index.js';
import { toolListing } from '../../src/tools/index.js';
import { agentPorts } from '../support/agent-map.js';
import { schemaErrors } from '../support/json-schema.js';

/** The concepts whose `Example:` facts are ops. */
const OP_CONCEPTS: ReadonlySet<string> = new Set(['ops', 'lineOps', 'planOps']);
const EXAMPLE_FACT = 'Example: ';

function listed() {
  const tool = toolListing().find((each) => each.name === APPLY_EDITS_NAME);
  if (tool === undefined) throw new Error('test: apply_edits is not listed');
  return tool;
}

/** Whether the schema a client is given takes the call `args`. */
const takes = (args: unknown): boolean => schemaErrors(listed().inputSchema, args).length === 0;

/** Every op the catalogue shows as an example: each entity's, each recipe's and the op concepts'. */
function catalogueOps(): { readonly from: string; readonly op: unknown }[] {
  return catalogueIndex(agentPorts()).entries.flatMap(({ entry }) => {
    if ((entry.section === 'entities' || entry.section === 'recipes') && entry.example !== null)
      return [{ from: `${entry.section} ${entry.name}`, op: JSON.parse(entry.example) }];
    if (entry.section !== 'concepts' || !OP_CONCEPTS.has(entry.name)) return [];
    return entry.notes
      .filter((fact) => fact.startsWith(EXAMPLE_FACT))
      .map((fact) => ({ from: `concept ${entry.name}`, op: JSON.parse(fact.slice(EXAMPLE_FACT.length)) }));
  });
}

const batchOf = (op: unknown) => ({ note: 'Check', ops: [op] });

describe('the apply_edits schema', () => {
  it('lists an object of named arguments with no choice at its top, in a description a client takes', () => {
    const { inputSchema, description } = listed();
    expect(description.length).toBeLessThanOrEqual(MAX_DESCRIPTION_CHARS);
    expect(inputSchema).toMatchObject({ type: 'object', additionalProperties: false });
    expect(inputSchema).not.toHaveProperty('oneOf');
    expect(inputSchema).not.toHaveProperty('anyOf');
  });

  it("takes every op the catalogue shows, the description's example and an apply of a token", () => {
    const ops = catalogueOps();
    expect(ops.filter(({ from }) => from.startsWith('concept')).length).toBeGreaterThan(1);
    expect(ops.filter(({ from }) => from.startsWith('recipes')).length).toBeGreaterThan(1);
    for (const { from, op } of ops) expect(schemaErrors(listed().inputSchema, batchOf(op)), from).toEqual([]);
    expect(takes(EXAMPLE_BATCH)).toBe(true);
    expect(takes({ apply: '1a2b3c4d', note: 'Add the beach quest' })).toBe(true);
  });

  it('refuses a field beside value, an unknown op and a missing id', () => {
    const area = { op: 'create', type: 'area', as: '$beach', value: { node: '4,2', range: 2 } };
    expect(takes(batchOf(area))).toBe(true);
    expect(takes(batchOf({ ...area, label: 'Beach' }))).toBe(false);
    expect(takes(batchOf({ op: 'update', type: 'rule', id: 'r1', value: {} }))).toBe(false);
    expect(takes(batchOf({ op: 'patch', type: 'rule', value: { active: false } }))).toBe(false);
    expect(takes(batchOf({ op: 'set_task', index: 0, expect: {}, set: {} }))).toBe(false);
    expect(takes(batchOf({ op: 'replace', type: 'ending', if_match: 'e1', value: {} }))).toBe(true);
  });
});
