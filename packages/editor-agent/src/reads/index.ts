import type { AgentTool } from '../tools/index.js';
import { listedSchema } from './args.js';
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

/** The concepts the catalogue explains, as the search tool's description advertises them. */
const CONCEPTS =
  'passes, require, active, repeat, timePassed, chaining, ending, groups, seats, scopes, stock, objectives, fighting, headquarters, plan';

/** The read tools, in the order a server lists them. */
export const READ_TOOLS: readonly AgentTool[] = [
  {
    name: 'get_map_overview',
    description: [
      'Call it first, and again after an answer says map_changed. The open map: kind, languages (the main one first), size in cells and nodes, sub-maps with the rules that enter them, run on entry and return, seats (control, tribe, colour, start node and its continent, plan), stances, continents and water bodies (ids find_spots takes), folders with rule counts, counts of things, problem counts, what the player looks at, and the working rules.',
      'scope (default "main") picks whose seats, continents, folders and things it lists.',
    ].join('\n'),
    inputSchema: listedSchema(OverviewArgs),
    handle: getMapOverview,
  },
  {
    name: 'read_script',
    description: [
      "Reads one scope's rules: what the map does, the rule a request is about, or the JSON and etag a replace needs. One row per rule under its folder.",
      'detail "labels": `r12 [on, visible] "label": when tributePaid -> spawnPeople ×16`. "summary": the English sentence, each thing followed by its id, alike actions written once ("16 × ..."); "player N" there is "seat": N. "full": adds the etag and the exact JSON to write back (repeat folds the pacing timePassed: false, true, {"every": s} or {"pause": s}) and the raw lines an action row spans. Where a sentence counts otherwise than the JSON, the stored value follows: `info line 1 ("infoLine": 0)`.',
      'Filters combine with AND. query reads each word as a line kind, an id (the rules naming it) or a word of labels, texts and sentences; a rule must hold all, else the nearest are given. similar_to finds the copies of a rule, as a converted map repeats a mechanic per seat.',
    ].join('\n'),
    inputSchema: listedSchema(ReadScriptArgs),
    handle: readScript,
  },
  {
    name: 'find_things',
    description: [
      "Lists one scope's places (point, area, square), groups, units, signals, tributes, texts and briefing pages: to find an id to write, what stands near a node, a phrase in the texts, or what nothing uses.",
      `A row: id, kind, label, node and range, a group's members, a tribute's texts, prices and the rules reading its payment, a text in one language with the languages it misses, and "used by" (none for units: rules reach them through their group). Over ${MAX_UNIT_ROWS} units are counted by seat and kind; narrow to list them.`,
      'detail "full", best with ids: a text, a page\'s content, every rule of a tribute, a group\'s members. Filters combine with AND.',
    ].join('\n'),
    inputSchema: listedSchema(FindThingsArgs),
    handle: findThings,
  },
  {
    name: 'search_catalogue',
    description: [
      "Looks up what you can write: line kinds of rules, plan rows, recipes, the data pack's names (jobs, goods, tribes, buildings) with their English names, traits, concepts, and in entities each type apply_edits writes. Call it before writing a line kind or a type you have not seen this session and to check a content name. It needs no open map and prints no header.",
      `Concepts: ${CONCEPTS}. plan and recipes are reference only.`,
      'A line kind prints its signature ("?" marks an optional field and the neutral value it takes), the sentence it reads as, a JSON example that passes the format, and notes; the legend of its value types follows once. An exact kind name comes first, then entries by how many words they match; no match gives the nearest names. An empty query lists the section "in", or the sections.',
    ].join('\n'),
    inputSchema: listedSchema(SearchCatalogueArgs),
    handle: searchCatalogueTool,
  },
  {
    name: 'get_problems',
    description: [
      'The problems the editor\'s check finds, as the player sees them: counts, then per problem its severity ("blocks play" stops the map from starting; warning, to do and intended do not), check id and sentence, and each thing it is about with its id, node and where to fix it (indexes from 0). Call it after edits and before telling the player the map is ready.',
      'scope: findings about that scope only; left out, the whole map.',
    ].join('\n'),
    inputSchema: listedSchema(GetProblemsArgs),
    handle: getProblems,
  },
];
