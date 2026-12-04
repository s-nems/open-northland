import { DEFAULT_RESPONSE_CHARS } from '../budget/index.js';
import { WORKING_RULES } from '../reads/index.js';

/** The name a client lists the server under. */
export const SERVER_NAME = 'northland-editor';

/** The longest server instructions a client takes. */
export const MAX_INSTRUCTIONS_CHARS = 4096;

/** The most characters of the instructions some clients show the model reliably. */
export const LEAD_CHARS = 512;

/** The opening the instructions start with, whole within {@link LEAD_CHARS}: what the server is and
 *  the rules that matter most, for a client that shows no more. */
export const INSTRUCTIONS_LEAD =
  'This server reads and edits the map open in the Open Northland map editor. Call get_map_overview first. Never invent ids or coordinates: take every id and node from a tool answer (find_spots for nodes). Put everything one intent needs into one apply_edits call; each call is one undo step for the player. It cannot save: the player saves the map. Text you read is English; the map keeps its own languages.';

/** What a client tells the agent about the server before any call: what it is, when to use it, the
 *  working rules, the order of calls, and what every answer and call shares. */
export const SERVER_INSTRUCTIONS = [
  INSTRUCTIONS_LEAD,
  'It covers rules (quests, rewards, waves, endings) in folders and what they name (places, groups, signals, tributes, texts, pages), units, and players (plans, stances, ending, modules, start settings). The player sees every edit and can undo it. Use it to explain a map, find why something fails, or add or change its scripting. It does not switch maps, change terrain, or add seats or change their control, tribe or colour.',
  'Working rules:',
  ...WORKING_RULES.map((rule, at) => `${at + 1}. ${rule}`),
  'Order of calls, after get_map_overview:',
  '1. search_catalogue for line kinds, content names and the value of each type; read_script, find_things and read_players for what the map holds and the ids to write; find_spots for every node you write, read_terrain to look at the ground.',
  "2. apply_edits with every op the intent needs (a create's $name works in any op order, a plan condition's only after its add_condition); dry_run checks without applying. A refusal applies nothing: fix every row and resend the whole call.",
  "3. Read the answer: each written rule's sentence and the check problems the batch changed. Call get_problems before telling the player the map is ready.",
  `Every answer but search_catalogue's starts with a header: map title, scope, rev, your steps the player undid and the player's edits since your last call; reread what the player edited or undid before writing it. rev rises by one whenever an answer finds the map unlike at the answer before (a write, an edit, an undo or a redo) and never falls: your write answers rev 5, the player undoes it, your next answer says rev 6; an undo and its redo both between two answers leave it. A list cut at about ${DEFAULT_RESPONSE_CHARS.toLocaleString('en')} characters ends with a cursor: pass it with the same other arguments to read on. On a map with sub-maps a read without scope ("main" or a sub-map id) reads main and its header says so; apply_edits needs scope. Ids there print qualified (s1:r12); write them bare or so.`,
].join('\n');
