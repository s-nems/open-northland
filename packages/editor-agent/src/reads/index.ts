import type { AgentTool } from '../tools/index.js';
import { listedSchema } from './args.js';
import { MAX_CATALOGUE_LIMIT, SearchCatalogueArgs, searchCatalogueTool } from './catalogue.js';
import { getMapOverview, OverviewArgs } from './overview.js';
import { GetProblemsArgs, getProblems } from './problems.js';
import { ReadScriptArgs, readScript, SCRIPT_FORMS } from './script.js';
import { FindThingsArgs, findThings, THINGS_FORMS } from './things.js';

export { type Compass, type Continent, continentsOf } from './continents.js';
export { MAX_LISTED_CONTINENTS, MAX_LISTED_FOLDERS } from './overview.js';
export { MAX_FINDINGS_PER_ROW } from './problems.js';
export { FOUND_KINDS, type FoundKind, MAX_UNIT_ROWS, TEXT_ROW_CHARS } from './things.js';
export { MAX_NAMED_USERS } from './uses.js';
export { findThings, getMapOverview, getProblems, MAX_CATALOGUE_LIMIT, readScript, searchCatalogueTool };

/** The longest description a client takes. */
export const MAX_DESCRIPTION_CHARS = 4096;

/** The read tools, in the order a server lists them. */
export const READ_TOOLS: readonly AgentTool[] = [
  {
    name: 'get_map_overview',
    description: [
      'What the map is and holds: kind, languages, size, sub-maps with the rules entering and leaving them, seats with starts and plans, stances, continents and water bodies (ids find_spots takes), folders, counts of things and problems, and what the player looks at. Call it first, and again after map_changed.',
      'Example: {"scope": "s1"}',
    ].join('\n'),
    inputSchema: listedSchema(OverviewArgs),
    readOnly: true,
    handle: getMapOverview,
  },
  {
    name: 'read_script',
    description: [
      "Reads one scope's rules under their folders: what the map does, the rule a request is about, or what a write needs.",
      'detail "labels" (line kinds), "summary" (sentences with ids), "full" (adds etag and JSON) or "flow" (the order: which rule starts, shows or enters which). Filters combine with AND.',
      'Example: {"query": "tributePaid", "detail": "summary"}',
      'More: search_catalogue concepts "details" and "filters".',
    ].join('\n'),
    inputSchema: listedSchema(ReadScriptArgs, SCRIPT_FORMS),
    readOnly: true,
    handle: readScript,
  },
  {
    name: 'find_things',
    description: [
      "Lists one scope's places, groups, units, signals, tributes, counters, buttons, questions, texts and briefing pages, and the map's files, with their ids and what uses them: an id to write, what stands near a node, a phrase in the texts, what nothing uses.",
      'Example: {"kinds": ["area"], "within": {"node": "120,80", "distance": 20}}',
      'Rows, filters and detail "full": search_catalogue concept "filters".',
    ].join('\n'),
    inputSchema: listedSchema(FindThingsArgs, THINGS_FORMS),
    readOnly: true,
    handle: findThings,
  },
  {
    name: 'search_catalogue',
    description: [
      "Looks up what you can write: rule line kinds, plan rows, recipes, the data pack's names (jobs, goods, tribes, buildings), traits, each type apply_edits writes (entities), and concepts: how rules run and the fine print of each tool. Call it before writing a kind or type new to you.",
      'Example: {"query": "spawn soldiers", "in": "actions"}',
      'An empty query lists the sections.',
    ].join('\n'),
    inputSchema: listedSchema(SearchCatalogueArgs),
    readOnly: true,
    handle: searchCatalogueTool,
  },
  {
    name: 'get_problems',
    description: [
      'The problems the editor\'s check finds, as the player sees them: counts, then each problem\'s severity ("blocks play" stops the map from starting), check id, sentence, and what it is about with ids and nodes. Call it after edits and before telling the player the map is ready.',
      'Example: {"scope": "s1"} (left out: the whole map)',
    ].join('\n'),
    inputSchema: listedSchema(GetProblemsArgs),
    readOnly: true,
    handle: getProblems,
  },
];
