import {
  MAP_GOAL_GOODS_MAX,
  MAP_MULTIPLAYER_GOALS_MAX,
  MAP_PLAYER_COLOR_COUNT,
  MAP_RELATION_FLAG_KEYS,
  MAP_SPECIAL_ITEM_KIND_COUNT,
  type MapAiSeat,
  type MapMultiplayerGoal,
  MapRelationFlag,
  type MapScript,
  type MapScriptLine,
} from '../schema/maps/script.js';
import { foldAiLines } from './ai.js';
import { holdsUnsafeInt, ownEntry, type ScriptLine, safeInt, type TokenCode } from './tokens.js';
import { weatherRectangle } from './weather.js';

type Lobby = NonNullable<MapScript['multiplayer']>;

/**
 * The rows of a map script's sections other than its `[MissionData]`, as they are read line by line.
 * `misc` takes, with the section it stood in, every `playermisc` line and every line no row was made
 * of. `seats` holds the roster's players, of which the first row counts.
 */
export interface ScriptRows {
  readonly players: MapScript['players'];
  readonly seats: Set<number>;
  readonly diplomacy: MapScript['diplomacy'];
  readonly relationFlags: MapScript['relationFlags'];
  readonly specialItems: MapScript['specialItems'];
  readonly permissions: NonNullable<MapScript['permissions']>;
  readonly ai: MapAiSeat[];
  readonly misc: MapScript['misc'];
  readonly humanNames: MapScript['humanNames'];
  readonly humanPalettes: MapScript['humanPalettes'];
  readonly tradeAgreements: MapScript['tradeAgreements'];
  readonly weather: MapScript['weather'];
  /** Present once a `[multiplayer]` section was read, empty or not. */
  multiplayer?: Lobby;
  /** Present once a `[misc_multiplayer_goals]` section was read. */
  multiplayerGoals?: MapMultiplayerGoal[];
}

export function emptyScriptRows(): ScriptRows {
  return {
    players: [],
    seats: new Set(),
    diplomacy: [],
    relationFlags: [],
    specialItems: [],
    permissions: [],
    ai: [],
    misc: [],
    humanNames: [],
    humanPalettes: [],
    tradeAgreements: [],
    weather: [],
  };
}

const PERMISSION_KINDS: Readonly<Record<string, 'job' | 'house' | 'good'>> = {
  allowjob: 'job',
  forbidjob: 'job',
  allowhouse: 'house',
  forbidhouse: 'house',
  allowgood: 'good',
  forbidgood: 'good',
};

const PLAYER_TYPE_NONE = 0;
const PLAYER_TYPE_HUMAN = 1;
const PLAYER_TYPE_AI = 2;
const PLAYER_TYPE_NAMES: Readonly<Record<number, 'human' | 'ai' | 'none'>> = {
  [PLAYER_TYPE_NONE]: 'none',
  [PLAYER_TYPE_HUMAN]: 'human',
  [PLAYER_TYPE_AI]: 'ai',
};
const DIPLOMACY_NAMES: Readonly<Record<number, 'friend' | 'neutral' | 'enemy'>> = {
  1: 'friend',
  2: 'neutral',
  3: 'enemy',
};

function asLine(line: ScriptLine): MapScriptLine {
  return { key: line.key, values: [...line.values] };
}

/** `player <slot> <type> <tribe> <colorId>` to a roster row, or undefined when malformed, so an
 *  out-of-range row degrades to `misc`. A script line names only the original's ten colours; the
 *  schema's wider range is for rows the map format lowers. */
function playerRow(p: ScriptLine, code: TokenCode): MapScript['players'][number] | undefined {
  const [slotRaw, typeRaw, tribeRaw, colorRaw] = p.values;
  const player = safeInt(slotRaw);
  const type = code(typeRaw);
  const tribeId = code(tribeRaw);
  const colorId = code(colorRaw);
  if (player === undefined || player < 0 || tribeId === undefined || tribeId < 1) return undefined;
  if (colorId === undefined || colorId < 0 || colorId >= MAP_PLAYER_COLOR_COUNT) return undefined;
  if (type !== PLAYER_TYPE_NONE && type !== PLAYER_TYPE_HUMAN && type !== PLAYER_TYPE_AI) return undefined;
  return {
    player,
    type: type === PLAYER_TYPE_NONE ? 'none' : type === PLAYER_TYPE_HUMAN ? 'human' : 'ai',
    tribeId,
    colorId,
  };
}

/** `add <player> <kind> [<houseType>]` to a starting paper, or undefined when malformed. */
function specialItemRow(p: ScriptLine, code: TokenCode): MapScript['specialItems'][number] | undefined {
  const [playerRaw, kindRaw, paramRaw] = p.values;
  const player = safeInt(playerRaw);
  const kind = code(kindRaw);
  const param = paramRaw === undefined ? 0 : code(paramRaw);
  if (player === undefined || player < 0 || param === undefined || param < 0) return undefined;
  if (kind === undefined || kind < 1 || kind > MAP_SPECIAL_ITEM_KIND_COUNT) return undefined;
  return { player, kind, param };
}

/** `diplomacy <from> <to> <state>` to a matrix row, or undefined when malformed. */
function diplomacyRow(p: ScriptLine, code: TokenCode): MapScript['diplomacy'][number] | undefined {
  const [fromRaw, toRaw, stateRaw] = p.values;
  const from = safeInt(fromRaw);
  const to = safeInt(toRaw);
  const state = DIPLOMACY_NAMES[code(stateRaw) ?? -1];
  if (from === undefined || from < 0 || to === undefined || to < 0 || state === undefined) {
    return undefined;
  }
  return { from, to, state };
}

/** Each relation flag by the line it is read from. */
const RELATION_FLAG_KINDS: ReadonlyMap<string, MapRelationFlag['kind']> = new Map(
  MapRelationFlag.shape.kind.options.map((kind) => [MAP_RELATION_FLAG_KEYS[kind], kind]),
);

/** A `[playermisc]` `relation* <a> <b>` line to a row, or undefined for any other line or a malformed
 *  one. A missing second slot reads 0, as the loader's integer read returns 0 at the end of the line
 *  in the original: the corpus's five single-slot `relationhide` lines pair with player 0. */
function relationFlagRow(p: ScriptLine): MapScript['relationFlags'][number] | undefined {
  const kind = RELATION_FLAG_KINDS.get(p.key.toLowerCase());
  const [aRaw, bRaw] = p.values;
  const a = safeInt(aRaw);
  const b = bRaw === undefined ? 0 : safeInt(bRaw);
  if (kind === undefined || a === undefined || a < 0 || b === undefined || b < 0) return undefined;
  return { kind, a, b };
}

/**
 * Folds the lines of one `[multiplayer]` section into the lobby table. Unrecognized lines stay
 * lossless in `other`, including the corpus's hand-wrapped `playeroption` continuation lines (a bare
 * `#PLAYER_TYPE_NONE` on its own line), which the original's keyed line parser would not attach either.
 */
function foldLobbyLines(lines: readonly ScriptLine[], out: Lobby, code: TokenCode): void {
  for (const p of lines) {
    const key = p.key.toLowerCase();
    if (key === 'playeroption') {
      const player = safeInt(p.values[0]);
      const allowed = p.values
        .slice(1)
        .map((token) => PLAYER_TYPE_NAMES[code(token) ?? -1])
        .filter((t): t is NonNullable<typeof t> => t !== undefined);
      if (player !== undefined && player >= 0 && allowed.length > 0) {
        if (!out.slotOptions.some((s) => s.player === player)) {
          out.slotOptions.push({ player, allowed: [...new Set(allowed)] });
        }
        continue;
      }
    } else if (key === 'playerhideinmenu') {
      const slots = p.values.map(safeInt).filter((n): n is number => n !== undefined && n >= 0);
      if (slots.length > 0) {
        for (const slot of slots) if (!out.hiddenSlots.includes(slot)) out.hiddenSlots.push(slot);
        continue;
      }
    } else if (key === 'playerfixcolors') {
      // Presence implies locked: a bare or unparsable value reads as `1` (the corpus only authors `1`).
      out.fixedColors = safeInt(p.values[0]) !== 0;
      continue;
    }
    out.other.push(asLine(p));
  }
}

/**
 * Folds the lines of one `[misc_multiplayer_goals]` section into `out`, the way the original's loader
 * reads it: keys match in any case, a row past the last slot and an unknown key are skipped,
 * `goalwonwhengoods` takes `good amount` pairs while numbers follow (a missing amount reads 0), and
 * `goalwonwheninhabitants` reads a missing number as 0. A skipped row goes to `skipped`.
 */
function foldGoalLines(
  lines: readonly ScriptLine[],
  out: MapMultiplayerGoal[],
  code: TokenCode,
  skipped: (line: ScriptLine) => void,
): void {
  for (const p of lines) {
    const key = p.key.toLowerCase();
    if (out.length === MAP_MULTIPLAYER_GOALS_MAX || holdsUnsafeInt(p.values)) skipped(p);
    else if (key === 'goalwonwhengoods') {
      const goods: { good: number; amount: number }[] = [];
      for (let i = 0; i < p.values.length && goods.length < MAP_GOAL_GOODS_MAX; i += 2) {
        const good = code(p.values[i]);
        if (good === undefined) break;
        goods.push({ good, amount: code(p.values[i + 1]) ?? 0 });
      }
      out.push({ kind: 'goods', goods });
    } else if (key === 'goalwonwheninhabitants') {
      out.push({
        kind: 'inhabitants',
        count: code(p.values[0]) ?? 0,
        soldiers: (code(p.values[1]) ?? 0) !== 0,
      });
    } else if (key === 'goalwonbymission') {
      out.push({ kind: 'wonByMission' });
    } else if (key === 'goallostbymission') {
      out.push({ kind: 'lostByMission' });
    } else skipped(p);
  }
}

/** `tradeagreement <houseId> <giveGood> <giveAmount> <takeGood> <takeAmount>`; a row short of five
 *  resolvable numbers is dropped, as the original skips it. */
function tradeAgreementRow(p: ScriptLine, code: TokenCode): MapScript['tradeAgreements'][number] | undefined {
  if (p.key.toLowerCase() !== 'tradeagreement') return undefined;
  const [missionId, giveGood, giveAmount, takeGood, takeAmount] = p.values.map(code);
  if (
    missionId === undefined ||
    giveGood === undefined ||
    giveAmount === undefined ||
    takeGood === undefined ||
    takeAmount === undefined ||
    giveGood < 0 ||
    takeGood < 0 ||
    giveAmount < 0 ||
    takeAmount < 0
  ) {
    return undefined;
  }
  return { missionId, giveGood, giveAmount, takeGood, takeAmount };
}

/** One `setname <humanId> <stringId>` row, or undefined when either id is malformed. */
function humanNameRow(p: ScriptLine): MapScript['humanNames'][number] | undefined {
  if (p.key.toLowerCase() !== 'setname') return undefined;
  const humanId = safeInt(p.values[0]);
  const stringId = safeInt(p.values[1]);
  return humanId === undefined || stringId === undefined ? undefined : { humanId, stringId };
}

/** One `setpalette <humanId> "<recipe>"` row, the recipe name as written; undefined when the id is
 *  malformed or the name blank. Original behavior: the key matches in any case. */
function humanPaletteRow(p: ScriptLine): MapScript['humanPalettes'][number] | undefined {
  if (p.key.toLowerCase() !== 'setpalette') return undefined;
  const humanId = safeInt(p.values[0]);
  const recipe = p.values[1]?.trim();
  return humanId === undefined || recipe === undefined || recipe === '' ? undefined : { humanId, recipe };
}

function permissionRow(
  p: ScriptLine,
  code: TokenCode,
): NonNullable<MapScript['permissions']>[number] | undefined {
  const key = p.key.toLowerCase();
  const kind = ownEntry(PERMISSION_KINDS, key);
  const allowed = key.startsWith('allow');
  const [player, tribe, typeId] = p.values.map(code);
  if (kind === undefined || (!allowed && !key.startsWith('forbid'))) return undefined;
  if (player === undefined || player < 0 || tribe === undefined || tribe < 0) return undefined;
  if (typeId === undefined || typeId < 0) return undefined;
  return { player, tribe, kind, typeId, allowed };
}

/** The section of a seat's authored start positions, `startposition <seat> <x> <y>`, which nothing
 *  reads: its lines are kept. */
const START_POSITIONS_SECTION = 'misc_startpositions';

/**
 * Folds the lines of one script section into `rows`; `section` is its lower-cased name, and `code`
 * reads a number the way the lines' source spells one. A line no row is made of, an unrecognized or
 * malformed one and every `[misc_startpositions]` line, goes to `rows.misc`, and a second `player`
 * line of a seat with it. Answers false, reading nothing, for a section that is none of the script's.
 * Keys match in any case, as the original matches its `[AIData]` and `setpalette` keys, and catalogue
 * maps write `PlayerNeverDies` or `Diplomacy`; a kept line keeps its spelling.
 */
export function foldScriptSection(
  rows: ScriptRows,
  section: string,
  lines: readonly ScriptLine[],
  code: TokenCode,
): boolean {
  const keep = (line: ScriptLine): void => {
    rows.misc.push({ section, ...asLine(line) });
  };
  /** Each line into `list` as the row `read` makes of it, or kept. */
  const each = <Row>(list: Row[], read: (line: ScriptLine) => Row | undefined): void => {
    for (const line of lines) {
      const row = read(line);
      if (row === undefined) keep(line);
      else list.push(row);
    }
  };
  switch (section) {
    case 'allowedthings':
      each(rows.permissions, (line) => permissionRow(line, code));
      return true;
    case 'misc_humannames':
      each(rows.humanNames, humanNameRow);
      return true;
    case 'misc_humangraphics':
      each(rows.humanPalettes, humanPaletteRow);
      return true;
    case 'misc_tradeagreement':
      each(rows.tradeAgreements, (line) => tradeAgreementRow(line, code));
      return true;
    case 'misc_weather':
      each(rows.weather, weatherRectangle);
      return true;
    case START_POSITIONS_SECTION:
      for (const line of lines) keep(line);
      return true;
    case 'playerdata':
      for (const line of lines) {
        const key = line.key.toLowerCase();
        const player = key === 'player' ? playerRow(line, code) : undefined;
        const diplomacy = key === 'diplomacy' ? diplomacyRow(line, code) : undefined;
        if (player !== undefined && !rows.seats.has(player.player)) {
          rows.seats.add(player.player);
          rows.players.push(player);
        } else if (diplomacy !== undefined) rows.diplomacy.push(diplomacy);
        else keep(line);
      }
      return true;
    case 'playermisc':
      each(rows.relationFlags, relationFlagRow);
      return true;
    case 'specialitems':
      each(rows.specialItems, (line) =>
        line.key.toLowerCase() === 'add' ? specialItemRow(line, code) : undefined,
      );
      return true;
    case 'multiplayer':
      rows.multiplayer ??= { slotOptions: [], hiddenSlots: [], other: [] };
      foldLobbyLines(lines, rows.multiplayer, code);
      return true;
    case 'misc_multiplayer_goals':
      rows.multiplayerGoals ??= [];
      foldGoalLines(lines, rows.multiplayerGoals, code, keep);
      return true;
    case 'aidata':
      foldAiLines(lines, rows.ai, code, keep);
      return true;
    default:
      return false;
  }
}
