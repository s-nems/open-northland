import { DEFAULT_RESPONSE_CHARS } from '../budget/index.js';

/** The name a client lists the server under. */
export const SERVER_NAME = 'northland-editor';

/** The longest server instructions a client takes. */
export const MAX_INSTRUCTIONS_CHARS = 4096;

/** The most characters of the instructions some clients show the model reliably. */
export const LEAD_CHARS = 512;

/** The opening the instructions start with, whole within {@link LEAD_CHARS}: what the server is and
 *  the rules that matter most, for a client that shows no more. */
export const INSTRUCTIONS_LEAD =
  'This server reads and edits the map open in the Open Northland map editor. Call get_map_overview first. Never invent ids or coordinates: take every id and node from a tool answer (find_spots for nodes). Put everything one intent needs into one apply_edits call; each call is one undo step for the player. It cannot save: the player saves the map.';

/** The rules every answer of this layer assumes beside the lead. */
export const WORKING_RULES: readonly string[] = [
  'Call get_map_overview again after an answer says map_changed.',
  'Take ids from the read tools and every node from find_spots, read_terrain or another answer, never from memory or arithmetic.',
  'A refusal applies nothing: read every row (path, code, what was sent, what would work), fix them all and resend the whole call.',
  "Write each text in the map's main language, and in every other language the overview lists unless the player asks otherwise.",
  'Reread what the header says the player edited or undid before writing it, and call get_problems before telling the player the map is ready.',
];

/** What a client tells the agent about the server before any call: what it is, its working rules, the
 *  order of calls, and what every answer shares. */
export const SERVER_INSTRUCTIONS = [
  INSTRUCTIONS_LEAD,
  'It covers rules (quests, rewards, waves, endings) in folders and what they name (places, groups, signals, tributes, texts, pages), units, and players (plans, stances, ending, modules, start settings). It does not switch maps, change terrain, or add seats or change their control, tribe or colour.',
  "Words: the tools write English; a map text (a name, objective, page or line text) is quoted as the author wrote it, in the map's main language, and an answer names that language once when the map has several. Labels are the author's own.",
  'Working rules:',
  ...WORKING_RULES.map((rule, at) => `${at + 1}. ${rule}`),
  'Calls: search_catalogue for line kinds, types, content names and the fine print of each tool (concepts); read_script, find_things and read_players for ids and etags; find_spots for nodes; then one apply_edits, with dry_run to check first.',
  `Every answer but search_catalogue's starts with a header: map | scope | rev | the player's edits and undos since your last call. rev rises whenever an answer finds the map changed, and never falls. A list cut at about ${DEFAULT_RESPONSE_CHARS.toLocaleString('en')} characters ends with a cursor: pass it with the same arguments to read on. On a map with sub-maps a read without scope reads main and apply_edits needs scope; ids print qualified (s1:r12), written bare or so.`,
].join('\n');
