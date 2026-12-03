import { describe, expect, it } from 'vitest';
import { MAX_DESCRIPTION_CHARS, READ_TOOLS } from '../../src/reads/index.js';

describe('the read tools', () => {
  it('are named once each, in snake_case', () => {
    const names = READ_TOOLS.map((tool) => tool.name);
    expect(new Set(names).size).toBe(names.length);
    for (const name of names) expect(name).toMatch(/^[a-z]+(_[a-z]+)+$/);
  });

  it('describe themselves within what a client takes', () => {
    for (const { description } of READ_TOOLS) expect(description.length).toBeLessThan(MAX_DESCRIPTION_CHARS);
  });

  it('take an object of named arguments, with no choice of shapes at its top', () => {
    for (const { inputSchema } of READ_TOOLS) {
      expect(inputSchema.type).toBe('object');
      expect(inputSchema).not.toHaveProperty('oneOf');
      expect(inputSchema).not.toHaveProperty('anyOf');
      expect(inputSchema.additionalProperties).toBe(false);
    }
  });
});
