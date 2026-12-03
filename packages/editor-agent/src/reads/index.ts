import { z } from 'zod';
import { DEFAULT_CATALOGUE_LIMIT, DEFAULT_LISTING_LIMIT, SECTION_TEXTS } from '../catalogue/index.js';
import type { AgentTool } from '../tools/index.js';
import { MAX_CATALOGUE_LIMIT, SearchCatalogueArgs, searchCatalogueTool } from './catalogue.js';
import { getMapOverview, OverviewArgs } from './overview.js';
import { GetProblemsArgs, getProblems } from './problems.js';
import { ReadScriptArgs, readScript } from './script.js';
import { FindThingsArgs, findThings, MAX_UNIT_ROWS } from './things.js';

export { type Compass, type Continent, continentsOf } from './continents.js';
export { MAX_LISTED_CONTINENTS, MAX_LISTED_FOLDERS, WORKING_RULES } from './overview.js';
export { MAX_FINDINGS_PER_ROW } from './problems.js';
export { FOUND_KINDS, type FoundKind, MAX_UNIT_ROWS, TEXT_ROW_CHARS } from './things.js';
export { MAX_NAMED_USERS } from './uses.js';
export { findThings, getMapOverview, getProblems, MAX_CATALOGUE_LIMIT, readScript, searchCatalogueTool };

/** The longest description a client takes. */
export const MAX_DESCRIPTION_CHARS = 4096;

const PAGING =
  'A long answer is cut at about 6,000 tokens and ends with "N more. Call again with cursor "...""; pass that cursor with the same other arguments to read on. Another tool or other arguments refuse it.';
const IDS =
  'On a map with sub-maps every id prints qualified by its scope (main:r12, s1:r12), and scope is required; ids are accepted bare or qualified within the scope passed.';

const schema = (args: z.ZodObject): Readonly<Record<string, unknown>> =>
  z.toJSONSchema(args, { io: 'input' });

/** The read tools, in the order a server lists them. */
export const READ_TOOLS: readonly AgentTool[] = [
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
      'Answers one line per rule under its folder heading. detail "labels": `r12 [on, visible] "label": when tributePaid -> spawnPeople ×16, showInfoText`, the kinds of its lines. "summary": its English sentence instead, naming each thing with its id in parentheses and its objective\'s text; alike actions in a row read once ("16 × ..." or one line with the values that differ). "full": also its etag for if_match, the exact JSON you would write back (`repeat` folds the pacing time condition: false, true, {"every": s} or {"pause": s}), and which action rows span several raw lines.',
      'A sentence that counts a number otherwise than the JSON (an info line or a level from 1, a density in percent) shows the stored value after it: `info line 1 ("line": 0)`.',
      'Filters, combined with AND: ids, folder, kinds, where, uses_of, query. query reads each word as a line kind, an id (the rules naming it) or a word of labels, of texts the rule names, then of sentences; a rule must hold every one, else the nearest rules answer, and the answer says how it read the query. Unknown ids and kinds are refused with the nearest that exist.',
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
      'One row per thing: id, kind, label, node and range where it has one, a group\'s name and member count, a signal\'s slot, a tribute\'s slot with the goods each rule adds to it and the rules opening it and waiting for its payment, a text in the main language (clipped) with the map languages it misses, and "used by" the rules and seat plans naming it. Units carry no "used by": rules reach them through their group.',
      'detail "full", best with ids, adds what a row leaves out: a text in every language, a page\'s whole content top down, every rule of a tribute, a group\'s members.',
      `When more than ${MAX_UNIT_ROWS} units match they are counted by seat and kind instead of listed; narrow to list them.`,
      'Filters, combined with AND: ids, kinds (any of point, area, square, group, unit, signal, tribute, text, page), seat (a seat number or "wild": units of it and groups with a member of it), within ({"node": "hx,hy", "distance": hexes}: places and units that close), label_like (part of a label, a group\'s name, a page\'s title, a tribute\'s offer text, a unit\'s content name or a text, in any language), unused (true: things nothing names, a group also without members; units are left out), uses_of (a rule id: the things that rule names).',
      PAGING,
      IDS,
    ].join('\n'),
    inputSchema: schema(FindThingsArgs),
    handle: findThings,
  },
  {
    name: 'search_catalogue',
    description: [
      "Looks up what you can write: line kinds of rules, plan rows, recipes, the data pack's names, traits and how rules run. Call it before writing a line whose kind or fields you have not seen in this session, and to find a valid content name (a job, good, tribe, building).",
      `Sections ("in"): ${Object.entries(SECTION_TEXTS)
        .map(([section, holds]) => `${section} (${holds})`)
        .join('; ')}.`,
      'A hit of conditions, actions or plan prints its signature (every field with its value type, "?" for optional with the neutral value it takes when left out), the English sentence it reads as, a ready JSON example that passes the format, and notes on caps and side effects. The legend of the value types the hits use (seat forms, people, ...) follows once at the end.',
      `It never answers nothing: words matching no entry give the nearest names by spelling. A word that is a kind's exact name returns that kind first; otherwise any word matches, entries matching more words ranking first. An empty query with "in" lists that section's names, an empty query without "in" lists the sections. Default limit ${DEFAULT_CATALOGUE_LIMIT} hits, ${DEFAULT_LISTING_LIMIT} for a listing, at most ${MAX_CATALOGUE_LIMIT}.`,
      'It reads the content, not the map: it needs no open map, takes no scope and prints no map header.',
    ].join('\n'),
    inputSchema: schema(SearchCatalogueArgs),
    handle: searchCatalogueTool,
  },
  {
    name: 'get_problems',
    description: [
      'Lists the problems the editor\'s check finds, as the player sees them: first the counts, then one row per problem with its severity ("blocks play" stops the player from starting the map; "warning", "to do" and "intended" do not), its check id and an English sentence, then each thing it is about with its id, its node where it has one, and where to fix it (a rule and line, a place, a seat plan field, the texts missing a language). Indexes in fix paths count from 0, as in JSON.',
      'Call it after edits to see what is left to fix, or before telling the player the map is ready.',
      'Arguments: scope, "main" or a sub-map id, to see only findings about it; left out, the whole map.',
      PAGING,
    ].join('\n'),
    inputSchema: schema(GetProblemsArgs),
    handle: getProblems,
  },
];
