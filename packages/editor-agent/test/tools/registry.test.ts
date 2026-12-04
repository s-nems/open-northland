import { describe, expect, it } from 'vitest';
import { catalogueIndex } from '../../src/catalogue/index.js';
import { MAX_DESCRIPTION_CHARS } from '../../src/reads/index.js';
import { createAgentSession } from '../../src/session/index.js';
import {
  AGENT_TOOLS,
  type AgentTool,
  callTool,
  INSTRUCTIONS_LEAD,
  LEAD_CHARS,
  MAX_INSTRUCTIONS_CHARS,
  SERVER_INSTRUCTIONS,
  SERVER_NAME,
  toolListing,
  WORKING_RULES,
} from '../../src/tools/index.js';
import { agentPorts } from '../support/agent-map.js';

/** What every agent session pays before its first call, the server's instructions and each tool's
 *  name, description and schema as a client lists them, in characters: about 3,000 tokens, the fine
 *  print living in the catalogue. A test design value. */
const UP_FRONT_BUDGET_CHARS = 12_000;

const listed = ({ name, description, inputSchema }: AgentTool) =>
  name.length + description.length + JSON.stringify(inputSchema).length;

describe('the tool registry', () => {
  it('lists the reads, the catalogue, the terrain tools and the write once each, in snake_case', () => {
    const names = AGENT_TOOLS.map((tool) => tool.name);
    expect(names).toEqual([
      'get_map_overview',
      'read_script',
      'find_things',
      'search_catalogue',
      'get_problems',
      'read_players',
      'read_terrain',
      'find_spots',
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

  it('lists schemas every client takes: one type per schema, never a list of them', () => {
    for (const { name, inputSchema } of toolListing())
      expect(listedTypeLists(inputSchema, name), name).toEqual([]);
  });

  it('costs a session a bounded number of characters before its first call', () => {
    const sizes = AGENT_TOOLS.map((tool) => `${tool.name} ${listed(tool)}`).join(', ');
    const total = AGENT_TOOLS.reduce((sum, tool) => sum + listed(tool), SERVER_INSTRUCTIONS.length);
    console.info(
      `editor agent up front: ${total} characters (instructions ${SERVER_INSTRUCTIONS.length}, ${sizes})`,
    );
    expect(total).toBeLessThan(UP_FRONT_BUDGET_CHARS);
  });

  it('marks every tool but the write read-only, and lists them as MCP tools/list does', () => {
    expect(AGENT_TOOLS.filter((tool) => !tool.readOnly).map((tool) => tool.name)).toEqual(['apply_edits']);
    const listing = toolListing();
    expect(listing.map((tool) => tool.name)).toEqual(AGENT_TOOLS.map((tool) => tool.name));
    expect(listing.find((tool) => tool.name === 'apply_edits')?.annotations).toEqual({
      title: 'Apply edits',
      readOnlyHint: false,
      destructiveHint: true,
      idempotentHint: false,
      openWorldHint: false,
    });
    expect(listing.find((tool) => tool.name === 'read_script')).toEqual({
      name: 'read_script',
      description: expect.any(String),
      inputSchema: expect.objectContaining({ type: 'object' }),
      annotations: { title: 'Read rules', readOnlyHint: true, idempotentHint: true, openWorldHint: false },
    });
    for (const { name, annotations } of listing) expect(annotations.title, name).not.toBe(name);
  });

  it('opens the instructions with a lead that stands alone within what some clients show', () => {
    expect(SERVER_INSTRUCTIONS.startsWith(`${INSTRUCTIONS_LEAD}\n`)).toBe(true);
    expect(INSTRUCTIONS_LEAD.length).toBeLessThanOrEqual(LEAD_CHARS);
    expect(INSTRUCTIONS_LEAD.endsWith('.')).toBe(true);
    const tools = new Set(AGENT_TOOLS.map((tool) => tool.name));
    const named = INSTRUCTIONS_LEAD.match(/\b[a-z]+(?:_[a-z]+)+\b/g) ?? [];
    expect(named.length).toBeGreaterThan(0);
    for (const name of named) expect(tools).toContain(name);
  });

  it('names the server and gives instructions within what a client takes, with every working rule', () => {
    expect(SERVER_NAME).toBe('northland-editor');
    expect(SERVER_INSTRUCTIONS.length).toBeLessThan(MAX_INSTRUCTIONS_CHARS);
    for (const [at, rule] of WORKING_RULES.entries())
      expect(SERVER_INSTRUCTIONS).toContain(`${at + 1}. ${rule}`);
  });

  it('points every description at search_catalogue entries that exist', () => {
    const names = new Set(catalogueIndex(agentPorts()).entries.map(({ entry }) => entry.name));
    for (const { name, description } of AGENT_TOOLS) {
      const pointed = description.match(/(?<=concepts? )"[A-Za-z]+"(?:, "[A-Za-z]+")*/g) ?? [];
      for (const each of pointed.flatMap((list) => list.match(/[A-Za-z]+/g) ?? []))
        expect(names, `${name} points at ${each}`).toContain(each);
    }
  });
});

/** Where in `schema` a `type` lists several types, which some clients and model providers refuse. */
function listedTypeLists(schema: unknown, path: string): string[] {
  if (Array.isArray(schema)) return schema.flatMap((each, at) => listedTypeLists(each, `${path}[${at}]`));
  if (typeof schema !== 'object' || schema === null) return [];
  return Object.entries(schema).flatMap(([key, value]) => [
    ...(key === 'type' && Array.isArray(value) ? [`${path}.type`] : []),
    ...listedTypeLists(value, `${path}.${key}`),
  ]);
}

/** Every key, enum value and constant of a JSON schema: the argument names and values a call may
 *  write. */
function schemaWords(schema: unknown, into = new Set<string>()): Set<string> {
  if (typeof schema === 'string') into.add(schema);
  else if (Array.isArray(schema)) for (const each of schema) schemaWords(each, into);
  else if (typeof schema === 'object' && schema !== null)
    for (const [key, value] of Object.entries(schema)) {
      into.add(key);
      if (key !== 'description') schemaWords(value, into);
    }
  return into;
}

const SNAKE_CASE = /\b[a-z]+(?:_[a-z]+)+\b/g;
/** A quoted word is a value to write, such as a content name, never a tool. */
const QUOTED_WORD = /"[a-z_]+"/g;
/** Words that name no tool and that no schema lists: the header's flag when another map opened, the
 *  op names and op fields of apply_edits, whose schema leaves an op open, and the fields of find_spots'
 *  avoid and among, which its listing says in short. */
const OTHER_WORDS: ReadonlySet<string> = new Set([
  'map_changed',
  'if_match',
  'add_lines',
  'set_fields',
  'remove_line',
  'remove_lines',
  'leave_empty',
  'add_condition',
  'add_task',
  'set_condition',
  'set_task',
  'remove_condition',
  'remove_task',
  'defended_by',
  'min_density',
]);

describe('the texts an agent reads', () => {
  it('name only registered tools, besides the arguments and values the schemas take', () => {
    const tools = new Set(AGENT_TOOLS.map((tool) => tool.name));
    const catalogue = catalogueIndex(agentPorts());
    const allowed = new Set([...tools, ...OTHER_WORDS, ...catalogue.entries.map(({ entry }) => entry.name)]);
    for (const tool of AGENT_TOOLS) schemaWords(tool.inputSchema, allowed);
    const texts = [
      SERVER_INSTRUCTIONS,
      ...AGENT_TOOLS.flatMap((tool) => [tool.description, JSON.stringify(tool.inputSchema)]),
      ...catalogue.entries.flatMap(({ entry }) => [entry.sentence, entry.signature ?? '', ...entry.notes]),
      ...catalogue.legend.values(),
    ];
    const words = texts.flatMap((text) => text.replace(QUOTED_WORD, '').match(SNAKE_CASE) ?? []);
    const unknown = new Set(words.filter((word) => !allowed.has(word)));
    expect([...unknown]).toEqual([]);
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
    expect(reply.text).toMatch(
      /^Exact match for "spawn people" in actions; \d+ other entries mention its words\./,
    );
    expect(reply.text).toContain('action spawnPeople');
  });

  it('answers several kinds named whole with one legend, or none when asked', async () => {
    const call = (legend?: boolean) =>
      callTool(agentPorts(), createAgentSession(), 'search_catalogue', {
        query: 'buildingCount goodsAmount spawnPeople',
        ...(legend === undefined ? {} : { legend }),
      });
    const reply = await call();
    expect(reply.text).toMatch(/^4 exact matches for "buildingCount goodsAmount spawnPeople"/);
    expect(reply.text.split('\n').filter((line) => line === 'Legend:')).toHaveLength(1);
    expect((await call(false)).text).not.toContain('Legend:');
  });

  it('gives each legend line once per session unless asked for all', async () => {
    const session = createAgentSession();
    const call = (query: string, legend?: boolean) =>
      callTool(agentPorts(), session, 'search_catalogue', {
        query,
        ...(legend === undefined ? {} : { legend }),
      });
    const first = (await call('spawnPeople')).text;
    expect(first).toContain('\nLegend:\nfields: ');
    const again = (await call('spawnPerson')).text;
    expect(again).not.toContain('\nfields: ');
    expect((await call('spawnPerson', true)).text).toContain('\nLegend:\nfields: ');
    const other = (await call('buildingCount')).text;
    expect(other).toMatch(
      /\nLegend, besides \d+ lines given before \(legend true repeats them\):\nhouseType: /,
    );
  });

  it('refuses an unknown argument of the catalogue with the keys it takes', async () => {
    const reply = await callTool(agentPorts(), createAgentSession(), 'search_catalogue', { q: 'wood' });
    expect(reply).toEqual({
      text: 'Nothing was read.\nunknownKey  unknown key "q". Accepted keys: query, in, limit, legend.\nRead search_catalogue concept "catalogue" for what each argument takes.',
      isError: true,
    });
  });
});
