import { WORKING_RULES } from '../reads/index.js';

/** The name a client lists the server under. */
export const SERVER_NAME = 'northland-editor';

/** The longest server instructions a client takes. */
export const MAX_INSTRUCTIONS_CHARS = 4096;

/** What a client tells the agent about the server before any call: what it is, when to use it, the
 *  working rules and the order of calls. */
export const SERVER_INSTRUCTIONS = [
  'This server reads and edits the map open in the Open Northland map editor: its rules, the scripting that runs quests, objectives, rewards, attack waves and endings, sorted in folders, and the places, groups, signals, tributes and texts the rules name. The player sees every edit at once and can undo it.',
  'Use it when the player asks what a map does, why something in it does not work, or to add or change its scripting. It does not save, open or switch maps, and it does not change terrain or seats.',
  'Working rules:',
  ...WORKING_RULES.map((rule, at) => `${at + 1}. ${rule}`),
  'Order of calls:',
  '1. get_map_overview: the map, its scopes (main and sub-maps), seats, languages, continents and folders.',
  '2. search_catalogue for the line kinds and content names you need; read_script and find_things for what the map already holds and the ids to write; find_spots for every node you write, read_terrain to see the ground around it.',
  '3. One apply_edits call per intent, holding every op it needs; dry_run checks one without applying it. A refusal applies nothing: fix every row it lists and send the whole call again.',
  '4. Read the answer: the sentence of each written rule and the check problems the batch added or removed. Call get_problems before telling the player the map is ready.',
  "Every answer but search_catalogue's starts with a header: map title, scope, rev (it rises by one with each change of the map, yours or the player's), and the player's own edits since your last call. When the player edited what you work on, read it again before writing. Text you read is English; the map's labels and texts stay in the author's languages.",
].join('\n');
