import { describe, expect, it } from 'vitest';
import { MAX_DESCRIPTION_CHARS } from '../../src/reads/index.js';
import { createAgentSession } from '../../src/session/index.js';
import {
  AGENT_TOOLS,
  type AgentTool,
  callTool,
  MAX_INSTRUCTIONS_CHARS,
  SERVER_INSTRUCTIONS,
  SERVER_NAME,
} from '../../src/tools/index.js';
import { agentPorts } from '../support/agent-map.js';

/** What every agent session pays before its first call, the server's instructions and each tool's
 *  name, description and schema as a client lists them, in characters: about 6,000 tokens. A test
 *  design value. */
const UP_FRONT_BUDGET_CHARS = 24_000;

const listed = ({ name, description, inputSchema }: AgentTool) =>
  name.length + description.length + JSON.stringify(inputSchema).length;

describe('the tool registry', () => {
  it('lists the reads, the catalogue and the write once each, in snake_case', () => {
    const names = AGENT_TOOLS.map((tool) => tool.name);
    expect(names).toEqual([
      'get_map_overview',
      'read_script',
      'find_things',
      'search_catalogue',
      'get_problems',
      'apply_edits',
    ]);
    expect(new Set(names).size).toBe(names.length);
    for (const name of names) expect(name).toMatch(/^[a-z]+(_[a-z]+)+$/);
  });

  it('describes each tool within what a client takes', () => {
    for (const { description } of AGENT_TOOLS) expect(description.length).toBeLessThan(MAX_DESCRIPTION_CHARS);
  });

  it('takes an object of named arguments, with no choice of shapes at its top', () => {
    for (const { inputSchema } of AGENT_TOOLS) {
      expect(inputSchema.type).toBe('object');
      expect(inputSchema).not.toHaveProperty('oneOf');
      expect(inputSchema).not.toHaveProperty('anyOf');
      expect(inputSchema.additionalProperties).toBe(false);
    }
  });

  it('costs a session a bounded number of characters before its first call', () => {
    const sizes = AGENT_TOOLS.map((tool) => `${tool.name} ${listed(tool)}`).join(', ');
    const total = AGENT_TOOLS.reduce((sum, tool) => sum + listed(tool), SERVER_INSTRUCTIONS.length);
    console.info(
      `editor agent up front: ${total} characters (instructions ${SERVER_INSTRUCTIONS.length}, ${sizes})`,
    );
    expect(total).toBeLessThan(UP_FRONT_BUDGET_CHARS);
  });

  it('names the server and gives instructions within what a client takes, with every working rule', () => {
    expect(SERVER_NAME).toBe('northland-editor');
    expect(SERVER_INSTRUCTIONS.length).toBeLessThan(MAX_INSTRUCTIONS_CHARS);
    expect(SERVER_INSTRUCTIONS).toContain('6. You cannot save');
  });
});

describe('callTool', () => {
  it('refuses an unknown tool with the nearest names', async () => {
    const reply = await callTool(agentPorts(), createAgentSession(), 'read_scripts', {});
    expect(reply.isError).toBe(true);
    expect(reply.text).toMatch(/^unknownTool {2}no tool "read_scripts"\. Nearest: read_script,/);
  });

  it('answers a refusal for a handler that throws, without its stack', async () => {
    const ports = agentPorts();
    const broken = {
      ...ports,
      map: () => {
        throw new Error('lanes gone\n    at somewhere (file.ts:1:1)');
      },
    };
    const reply = await callTool(broken, createAgentSession(), 'get_map_overview', {});
    expect(reply).toEqual({
      text: 'internal  get_map_overview failed unexpectedly (lanes gone). Retrying will not help.',
      isError: true,
    });
  });

  it('serves the catalogue without an open map and without a header', async () => {
    const reply = await callTool(agentPorts(null), createAgentSession(), 'search_catalogue', {
      query: 'spawn people',
      in: 'actions',
      limit: 1,
    });
    expect(reply.isError).toBe(false);
    expect(reply.text.startsWith('1 entry matches') || /^\d+ entries match/.test(reply.text)).toBe(true);
    expect(reply.text).toContain('action spawnPeople');
  });

  it('refuses an unknown argument of the catalogue with the keys it takes', async () => {
    const reply = await callTool(agentPorts(), createAgentSession(), 'search_catalogue', { q: 'wood' });
    expect(reply).toEqual({
      text: 'Nothing was read.\nunknownKey  unknown key "q". Accepted keys: query, in, limit.',
      isError: true,
    });
  });
});
