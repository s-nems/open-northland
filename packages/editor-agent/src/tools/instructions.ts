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

/** What the lead leaves out, one rule each: the server's reach, the order of calls, refusals, the
 *  player's edits, texts and the header every answer shares. */
export const WORKING_RULES: readonly string[] = [
  'It edits rules (quests, rewards, waves, endings) in folders and what they name (places, groups, signals, tributes, counters, buttons, questions, texts, pages), units, and players (plans, stances, ending, mode, start settings). It does not switch maps, change terrain, add files (pictures, recordings, films), or add seats or change their control, tribe or colour.',
  'Calls: search_catalogue for line kinds, types, content names and each tool\'s fine print (concepts); read_script, find_things and read_players for ids and etags; find_spots for nodes; then one apply_edits: dry_run checks it, {"apply": token} commits what it checked.',
  'A refusal applies nothing: read every row (path, code, what was sent, what would work), fix them all and resend the whole call.',
  'Call get_map_overview again after an answer says map_changed, reread what the header says the player edited or undid before writing it, and call get_problems before telling the player the map is ready.',
  "Texts: the tools write English; a map text is quoted as the author wrote it, and an answer names its language once when the map has several. Write each text in the map's main language and in every other language the overview lists, unless the player asks otherwise.",
  `Every answer but search_catalogue's starts with a header: map | scope | rev | the player's edits and undos since your last call; rev rises whenever an answer finds the map changed. A list cut at about ${DEFAULT_RESPONSE_CHARS.toLocaleString('en')} characters ends with a cursor: pass it with the same arguments to read on. On a map with sub-maps a read without scope reads main and apply_edits needs scope; ids print qualified (s1:r12), written bare or so.`,
];

/** What a client tells the agent about the server before any call: the lead, then one numbered list. */
export const SERVER_INSTRUCTIONS = [
  INSTRUCTIONS_LEAD,
  ...WORKING_RULES.map((rule, at) => `${at + 1}. ${rule}`),
].join('\n');
