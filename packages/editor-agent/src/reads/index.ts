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
  'passes, require, active, repeat, timePassed, chaining, ending, groups, seats, scopes, stock, objectives, fighting, spawns, buildings, texts, headquarters, plan';

/** The read tools, in the order a server lists them. */
export const READ_TOOLS: readonly AgentTool[] = [
  {
    name: 'get_map_overview',
    description: [
      'Call it first, and again after an answer says map_changed. The open map: kind, languages (main first), size in cells and nodes, sub-maps with the rules that enter them, run on entry and return, seats (control, tribe, colour, start node and its continent, plan), stances, continents and water bodies (ids find_spots takes), folders with rule counts, counts of things, problem counts, what the player looks at, and the working rules.',
      'scope (default "main") picks whose seats, continents, folders and things it lists.',
    ].join('\n'),
    inputSchema: listedSchema(OverviewArgs),
    readOnly: true,
    handle: getMapOverview,
  },
  {
    name: 'read_script',
    description: [
      "Reads one scope's rules: what the map does, the rule a request is about, or the JSON and etag a replace needs, one row per rule under its folder.",
      'detail "labels": `r12 [on, visible] "label": when tributePaid -> spawnPeople ×16`. "summary": the English sentence, each thing followed by its id, alike actions once ("actions[2..17]: 16 × ..."); "player N" is "seat": N. "full": adds the etag and the JSON to write back (repeat folds the pacing timePassed: false, true, {"every": s} or {"pause": s}). Every index printed is one of that JSON\'s arrays. Where a sentence counts otherwise, the stored value follows: `info line 1 ("infoLine": 0)`.',
      "Filters combine with AND. query reads each word as a line kind, an id (the rules naming it) or a word of labels, texts and sentences; a rule must hold all, else the nearest are given. similar_to finds a rule's copies, as a converted map repeats a mechanic per seat.",
    ].join('\n'),
    inputSchema: listedSchema(ReadScriptArgs),
    readOnly: true,
    handle: readScript,
  },
  {
    name: 'find_things',
    description: [
      "Lists one scope's places (point, area, square), groups, units, signals, tributes, texts and briefing pages: to find an id to write, what stands near a node, a phrase in the texts, or what nothing uses.",
      `A row: id, kind, label, node and range, a group's members, a tribute's texts, prices and paying rules, a text in one language with the languages it misses, and "used by" (none for units: rules reach them through their group). Over ${MAX_UNIT_ROWS} units are counted by seat and kind.`,
      'detail "full", best with ids: a text, a page\'s blocks by index, every rule of a tribute, a group\'s members. Filters combine with AND.',
    ].join('\n'),
    inputSchema: listedSchema(FindThingsArgs),
    readOnly: true,
    handle: findThings,
  },
  {
    name: 'search_catalogue',
    description: [
      "Looks up what you can write: line kinds of rules, plan rows, recipes, the data pack's names (jobs, goods, tribes, buildings) with their English names, traits, concepts, and in entities each type apply_edits writes. Call it before writing a line kind or a type you have not seen this session and to check a content name. It needs no open map.",
      `Concepts: ${CONCEPTS}. recipes are reference only.`,
      'A line kind prints its signature ("?" marks an optional field and its neutral value), its sentence, a JSON example and notes; one legend of value types follows. Exact names come first, each one the query holds, then entries by words matched; no match gives the nearest names by spelling. An empty query lists the section "in", or the sections.',
    ].join('\n'),
    inputSchema: listedSchema(SearchCatalogueArgs),
    readOnly: true,
    handle: searchCatalogueTool,
  },
  {
    name: 'get_problems',
    description: [
      'The problems the editor\'s check finds, as the player sees them: counts, then per problem its severity ("blocks play" stops the map from starting; warning, to do and intended do not), check id and sentence, and each thing it is about with its id, node and where to fix it (indexes from 0). Call it after edits and before telling the player the map is ready.',
      'scope: findings about that scope only; left out, the whole map.',
    ].join('\n'),
    inputSchema: listedSchema(GetProblemsArgs),
    readOnly: true,
    handle: getProblems,
  },
];
