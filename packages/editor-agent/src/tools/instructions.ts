import { DEFAULT_RESPONSE_CHARS } from '../budget/index.js';
import { WORKING_RULES } from '../reads/index.js';

/** The name a client lists the server under. */
export const SERVER_NAME = 'northland-editor';

/** The longest server instructions a client takes. */
export const MAX_INSTRUCTIONS_CHARS = 4096;

/** What a client tells the agent about the server before any call: what it is, when to use it, the
 *  working rules, the order of calls, and what every answer and call shares. */
export const SERVER_INSTRUCTIONS = [
  'This server reads and edits the map open in the Open Northland map editor: its rules (the scripting behind quests, objectives, rewards, attack waves and endings) in folders, the places, groups, signals, tributes, texts and briefing pages they name, the units standing on the map, and its players: the plans of computer seats, stances, the ending, modules and start settings. The player sees every edit at once and can undo it. Use it when the player asks what a map does, why something in it does not work, or to add or change its scripting. It does not save, open or switch maps, change terrain, or add seats or change their control, tribe or colour.',
  'Working rules:',
  ...WORKING_RULES.map((rule, at) => `${at + 1}. ${rule}`),
  'Order of calls:',
  '1. get_map_overview.',
  '2. search_catalogue for line kinds, content names and the value of each type; read_script, find_things and read_players for what the map holds and the ids to write; find_spots for every node you write, read_terrain to look at the ground.',
  "3. One apply_edits call per intent with every op it needs (a create's $name works in any op order, a plan condition's only after its add_condition); dry_run checks it without applying. A refusal applies nothing: fix every row it lists and send the whole call again.",
  "4. Read the answer: each written rule's sentence and the check problems the batch changed. Call get_problems before telling the player the map is ready.",
  `Every answer but search_catalogue's starts with a header: map title, scope, rev, your steps the player undid and the player's edits since your last call; read again what the player edited or undid before writing it. rev rises by one each time an answer finds the map changed since the answer before, by you or the player, and stays while the map is as it was then, as after an undo and its redo. A list cut at about ${DEFAULT_RESPONSE_CHARS.toLocaleString('en')} characters ends with a cursor: pass it with the same other arguments to read on. On a map with sub-maps every call takes scope ("main" or a sub-map id) and ids print qualified (main:r12, s1:r12); write them bare or qualified by the call's scope. Text you read is English; the map's labels and texts stay in the author's languages.`,
].join('\n');
