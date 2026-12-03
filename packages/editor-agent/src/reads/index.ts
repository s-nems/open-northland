import { z } from 'zod';
import type { ToolReply } from '../call/index.js';
import type { AgentPorts } from '../ports/index.js';
import type { AgentSession } from '../session/index.js';
import { getMapOverview, OverviewArgs } from './overview.js';
import { GetProblemsArgs, getProblems } from './problems.js';
import { ReadScriptArgs, readScript } from './script.js';
import { FindThingsArgs, findThings, MAX_UNIT_ROWS } from './things.js';

export { type Compass, type Continent, continentsOf } from './continents.js';
export { MAX_LISTED_CONTINENTS, MAX_LISTED_FOLDERS, WORKING_RULES } from './overview.js';
export { MAX_FINDINGS_PER_ROW } from './problems.js';
export { FOUND_KINDS, type FoundKind, MAX_UNIT_ROWS, TEXT_ROW_CHARS } from './things.js';
export { MAX_NAMED_USERS } from './uses.js';
export { findThings, getMapOverview, getProblems, readScript };

/** The longest description a client takes. */
export const MAX_DESCRIPTION_CHARS = 4096;

export type ToolHandler = (
  ports: AgentPorts,
  session: AgentSession,
  args: unknown,
) => ToolReply | Promise<ToolReply>;

/** A tool as a server lists it: what an agent reads to choose and call it, and its handler. */
export interface ReadTool {
  readonly name: string;
  readonly description: string;
  readonly inputSchema: Readonly<Record<string, unknown>>;
  readonly handle: ToolHandler;
}

const PAGING =
  'A long answer is cut at about 6,000 tokens and ends with "N more. Call again with cursor "...""; pass that cursor with the same other arguments to read on.';
const IDS =
  'On a map with sub-maps every id prints qualified by its scope (main:r12, s1:r12), and scope is required; ids are accepted bare or qualified within the scope passed.';

const schema = (args: z.ZodObject): Readonly<Record<string, unknown>> =>
  z.toJSONSchema(args, { io: 'input' });

/** The read tools, in the order a server lists them. */
export const READ_TOOLS: readonly ReadTool[] = [
  {
    name: 'get_map_overview',
    description: [
      'Call this first, and again after any answer says map_changed. Returns what the open map is and holds: kind, main language and every language its texts use, size in cells and nodes, sub-maps, seats (control, tribe, colour, start node, the continent it starts on, whether it has a computer plan), the stances between seats, continents and water bodies (id, size, bounding box, centre node, compass word, seats starting there), folders with rule counts, counts of places, groups, units, signals, tributes, texts and pages, problem counts, what the player is looking at and has selected, and the working rules that apply to every call.',
      'Arguments: scope, "main" (default) or a sub-map id; seats, continents, folders and things are of that scope.',
      'Positions are lattice nodes "hx,hy"; distances are hexes. "player N" in rule sentences and "seat": N in JSON are the same number.',
    ].join('\n'),
    inputSchema: schema(OverviewArgs),
    handle: getMapOverview,
  },
  {
    name: 'read_script',
    description: [
      'Reads the rules of one scope. Call it to see what the map already does before writing rules, to find the rule a request is about, or to get the JSON and etag a replace needs.',
      'detail "summary" (default) answers one line per rule under its folder heading: `r12 [on, repeat 300s] "label": sentence`, the sentence naming each thing with its id in parentheses. detail "full" adds per rule the exact JSON you would write back (`repeat` folds the pacing time condition: false, true, {"every": s} or {"pause": s}), its etag for if_match, and which action rows span several raw lines.',
      'Filters, combined with AND: ids (rule ids), folder (a folder id), uses_of (an id of a place, group, signal, tribute, text, page or rule: the rules naming it), query (words matched case-insensitively against labels, sentences, line kinds and ids; any word matches, rules holding more words rank first). Unknown ids are refused with the nearest ids that exist.',
      PAGING,
      IDS,
    ].join('\n'),
    inputSchema: schema(ReadScriptArgs),
    handle: readScript,
  },
  {
    name: 'find_things',
    description: [
      'Lists what rules name and where things stand: places (kinds point, area, square), groups, units, signals, tributes, texts and briefing pages of one scope. Call it to find an id to write, to check what exists near a node, or to find what nothing uses.',
      'One row per thing: id, kind, label, node and range where it has one, a group\'s members, a signal\'s slot, a tribute\'s slot and the goods its lines ask, a text in the main language with the map languages it misses, and "used by" the rules and seat plans naming it. Units carry no "used by": rules reach them through their group.',
      `When more than ${MAX_UNIT_ROWS} units match they are counted by seat and kind instead of listed; narrow to list them.`,
      'Filters, combined with AND: kinds (any of point, area, square, group, unit, signal, tribute, text, page), seat (a seat number or "wild": units of it and groups with a member of it), within ({"node": "hx,hy", "distance": hexes}: places and units that close), label_like (part of a label, a unit\'s content name or a text), unused (true: things nothing names, a group also without members; units are left out), uses_of (a rule id: the things that rule names).',
      PAGING,
      IDS,
    ].join('\n'),
    inputSchema: schema(FindThingsArgs),
    handle: findThings,
  },
  {
    name: 'get_problems',
    description: [
      'Lists the problems the editor\'s check finds, as the player sees them: first the counts, then one row per problem with its severity ("blocks play" stops the player from starting the map; "warning", "to do" and "intended" do not), its check id and an English sentence, then each thing it is about with its id, its node where it has one, and where to fix it (a rule and line, a place, a seat plan field, a text).',
      'Call it after edits to see what is left to fix, or before telling the player the map is ready.',
      'Arguments: scope, "main" or a sub-map id, to see only findings about it; left out, the whole map.',
      PAGING,
    ].join('\n'),
    inputSchema: schema(GetProblemsArgs),
    handle: getProblems,
  },
];
